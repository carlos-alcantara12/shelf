// API do perfil de leitor e rascunho das respostas no navegador.
//
// Quem ainda não tem conta responde o questionário sem se cadastrar: as
// respostas ficam no localStorage até o cadastro, quando são enviadas ao servidor.

import { apiRequest, publicRequest } from "./api";
import { readStoredValue, removeStoredValue, writeStoredValue } from "./storage";

const DRAFT_KEY = "shelf:diagnostico";
const RESULT_KEY = "shelf:diagnostico-resultado";
const AUTO_ADVANCE_KEY = "shelf:diagnostico-autoavancar";
const DRAFT_VERSION = 3;
const DRAFT_TTL = 30 * 24 * 60 * 60 * 1000; // rascunhos expiram em 30 dias

/** O teste é adaptativo: o nível define quantas perguntas são feitas; quais, o servidor escolhe a cada resposta. */
export const LEVELS = [
  {
    level: 1,
    title: "Rápido",
    questions: 12,
    time: "Aprox. 3 min",
    tagline: "O essencial e o seu canto no gênero que você mais lê.",
    gives: ["Seu tipo de leitor, com % de compatibilidade", "Seus gêneros e o seu nicho", "Leitores famosos que leem como você"],
  },
  {
    level: 2,
    title: "Intermediário",
    questions: 24,
    time: "Aprox. 6 min",
    tagline: "As perguntas mudam conforme você responde, para separar leitores parecidos.",
    gives: ["Tudo do Rápido, com dois nichos", "Dilemas que afinam ritmo, tom e finais", "Traços com intensidade: forte, inclinado ou equilibrado"],
    recommended: true,
  },
  {
    level: 3,
    title: "Completo",
    questions: 40,
    time: "Aprox. 10 min",
    tagline: "O retrato mais fiel: hábitos, motivações, rotina e três nichos.",
    gives: ["Tudo do Intermediário", "Seus hábitos, motivações e rotina", "A maior precisão nos leitores compatíveis"],
  },
];

export const levelInfo = (level) => LEVELS.find((item) => item.level === level);

// ---------- Servidor ----------

export const fetchQuestions = (signal) => publicRequest("/diagnostic/questions/?level=3", { signal });

/** Próxima pergunta do teste adaptativo: { done, question: {…, reason}, phase, position, total }. */
export const fetchNextQuestion = ({ level, answers }, signal) =>
  publicRequest("/diagnostic/next/", { method: "POST", body: JSON.stringify({ level, answers }), signal });

export const evaluateProfile = ({ level, answers }, signal) =>
  publicRequest("/diagnostic/evaluate/", { method: "POST", body: JSON.stringify({ level, answers }), signal });

/** Livros do catálogo curado que combinam com o perfil. As capas vêm depois, uma a uma (`fetchBookCover`). */
export const fetchRecommendations = ({ level, answers }, signal) =>
  publicRequest("/diagnostic/recommendations/", { method: "POST", body: JSON.stringify({ level, answers }), signal });

/** Capa e dados da obra no catálogo online: { cover_url, book }. `book` serve para salvar na estante. */
export const fetchBookCover = (bookId, signal) => publicRequest(`/diagnostic/books/${bookId}/cover/`, { signal });

export const saveProfile = ({ level, answers }) =>
  apiRequest("/diagnostic/profile/", { method: "PUT", body: JSON.stringify({ level, answers }) });

// ---------- Rascunho no navegador ----------

/**
 * Formato: { v, savedAt, level: 1|2|3, answers: { q01: ..., q02: null }, path: [ids na ordem em que foram feitas],
 *   reasons: { q41: { reason, phase } }, stash: { respostas descartadas, para pré-preencher }, step: índice em path|null,
 *   editing, bankVersion }.
 * `null` numa resposta significa "prefiro não responder"; ausente é "ainda não respondida".
 */
export function loadDraft() {
  const raw = readStoredValue(DRAFT_KEY);
  if (!raw) return null;
  try {
    const draft = JSON.parse(raw);
    // Rascunhos de formatos antigos (antes do teste adaptativo) não têm o caminho das perguntas: recomeçam.
    const valid =
      draft &&
      draft.v === DRAFT_VERSION &&
      [1, 2, 3].includes(draft.level) &&
      draft.answers &&
      typeof draft.answers === "object" &&
      !Array.isArray(draft.answers);
    if (!valid) return null;
    if (draft.savedAt && Date.now() - draft.savedAt > DRAFT_TTL) {
      clearDraft();
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

export function saveDraft(draft) {
  writeStoredValue(DRAFT_KEY, JSON.stringify({ ...draft, v: DRAFT_VERSION, savedAt: Date.now() }));
}

export function clearDraft() {
  removeStoredValue(DRAFT_KEY);
  removeStoredValue(RESULT_KEY);
}

/** Quantas perguntas já foram respondidas ou puladas. */
export const answeredCount = (draft) => (draft ? Object.keys(draft.answers).length : 0);

// ---------- Último resultado (o relatório sobrevive a recarregar) ----------

const answersKey = (answers) => JSON.stringify(Object.keys(answers).sort().map((key) => [key, answers[key]]));

export function loadCachedResult(answers) {
  const raw = readStoredValue(RESULT_KEY);
  if (!raw) return null;
  try {
    const cached = JSON.parse(raw);
    const fresh = cached.savedAt && Date.now() - cached.savedAt <= DRAFT_TTL;
    return fresh && cached.key === answersKey(answers) ? cached.result : null;
  } catch {
    return null;
  }
}

export function saveCachedResult(answers, result) {
  writeStoredValue(RESULT_KEY, JSON.stringify({ key: answersKey(answers), result, savedAt: Date.now() }));
}

// ---------- Preferência: avançar ao responder ----------

export const getAutoAdvance = () => readStoredValue(AUTO_ADVANCE_KEY) !== "off";
export const setAutoAdvance = (enabled) => writeStoredValue(AUTO_ADVANCE_KEY, enabled ? "on" : "off");

/** Eixos do retrato de leitor; o resultado diz quais ainda não têm resposta (`unknown_axes`). */
export const TOTAL_AXES = 30;

/** Quanto do retrato está respondido, de 0 a 100. */
export const profileCompleteness = (result) =>
  Math.round(((TOTAL_AXES - Math.min(TOTAL_AXES, result?.unknown_axes?.length ?? TOTAL_AXES)) / TOTAL_AXES) * 100);

/** Com menos de 40% do retrato respondido, um percentual de compatibilidade passa mais certeza do que o teste tem. */
export const isEarlyProfile = (result) => profileCompleteness(result) < 40;
