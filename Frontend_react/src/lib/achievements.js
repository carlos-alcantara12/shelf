import { RANK_STEPS, rankIndexFor } from "./readerCard";

// Conquistas do leitor: a recompensa pelo tempo lido. As metas de horas e de livros são as das patentes do
// cartão (Prata, Ouro, Diamante), para que cada conquista seja um passo visível rumo à próxima patente.
// `stats`: { minutes, books, pages, bestStreak, notes }, todos da história inteira do leitor.

const hours = (stats) => Math.floor(stats.minutes / 60);

export const ACHIEVEMENTS = [
  { id: "tempo-1", group: "Tempo lido", label: "Primeira hora", goal: 1, unit: ["hora", "horas"], value: hours },
  { id: "tempo-10", group: "Tempo lido", label: "10 horas de leitura", goal: 10, unit: ["hora", "horas"], value: hours },
  { id: "tempo-50", group: "Tempo lido", label: "50 horas de leitura", goal: 50, unit: ["hora", "horas"], value: hours, rank: "prata" },
  { id: "tempo-150", group: "Tempo lido", label: "150 horas de leitura", goal: 150, unit: ["hora", "horas"], value: hours, rank: "ouro" },
  { id: "tempo-300", group: "Tempo lido", label: "300 horas de leitura", goal: 300, unit: ["hora", "horas"], value: hours, rank: "diamante" },
  { id: "livros-1", group: "Livros", label: "Primeiro livro", goal: 1, unit: ["livro", "livros"], value: (s) => s.books },
  { id: "livros-10", group: "Livros", label: "10 livros", goal: 10, unit: ["livro", "livros"], value: (s) => s.books, rank: "prata" },
  { id: "livros-30", group: "Livros", label: "30 livros", goal: 30, unit: ["livro", "livros"], value: (s) => s.books, rank: "ouro" },
  { id: "livros-60", group: "Livros", label: "60 livros", goal: 60, unit: ["livro", "livros"], value: (s) => s.books, rank: "diamante" },
  { id: "sequencia-7", group: "Constância", label: "Uma semana seguida", goal: 7, unit: ["dia", "dias"], value: (s) => s.bestStreak },
  { id: "sequencia-30", group: "Constância", label: "Um mês seguido", goal: 30, unit: ["dia", "dias"], value: (s) => s.bestStreak },
  { id: "sequencia-100", group: "Constância", label: "100 dias seguidos", goal: 100, unit: ["dia", "dias"], value: (s) => s.bestStreak },
  { id: "paginas-1000", group: "Páginas", label: "Mil páginas", goal: 1000, unit: ["página", "páginas"], value: (s) => s.pages },
  { id: "paginas-5000", group: "Páginas", label: "5 mil páginas", goal: 5000, unit: ["página", "páginas"], value: (s) => s.pages },
  { id: "anotacoes-25", group: "Anotações", label: "25 anotações", goal: 25, unit: ["anotação", "anotações"], value: (s) => s.notes },
];

/** Números do resumo (GET /reading-stats/?summary=1) no formato das conquistas. */
export function statsFromSummary(summary) {
  return {
    minutes: summary?.minutes || 0,
    books: summary?.books_finished || 0,
    pages: summary?.pages || 0,
    bestStreak: summary?.streak?.best || 0,
    notes: summary?.notes || 0,
  };
}

/** Cada conquista com o valor atual, se foi alcançada e quanto falta (0 a 1). */
export function achievementsFor(stats) {
  return ACHIEVEMENTS.map((item) => {
    const value = Math.max(0, item.value(stats));
    return { ...item, value: Math.min(value, item.goal), done: value >= item.goal, progress: Math.min(1, value / item.goal) };
  });
}

/** O que falta para a próxima patente do cartão, em livros e horas (null na patente máxima). */
export function nextRankFor(stats) {
  const current = { books: stats.books, hours: hours(stats) };
  const next = RANK_STEPS[rankIndexFor(current) + 1];
  if (!next) return null;
  return { name: next.name, books: Math.max(0, next.books - current.books), hours: Math.max(0, next.hours - current.hours) };
}

/** "faltam 4 livros e 12 horas de leitura" (só o que ainda falta). */
export function nextRankText(next) {
  const parts = [
    next.books > 0 && `${next.books} ${next.books === 1 ? "livro" : "livros"}`,
    next.hours > 0 && `${next.hours} ${next.hours === 1 ? "hora" : "horas"} de leitura`,
  ].filter(Boolean);
  return `${parts.length === 1 && (next.books === 1 || (!next.books && next.hours === 1)) ? "falta" : "faltam"} ${parts.join(" e ")}`;
}

// Conquistas já mostradas ficam guardadas neste aparelho, para cada uma ser comemorada uma vez só.
const seenKey = (username) => `shelf:conquistas:${username || "anon"}`;

/** Guarda as conquistas atuais como vistas, só se este aparelho ainda não guardou nenhuma (o perfil já as mostra). */
export function seedAchievements(username, stats) {
  try {
    if (window.localStorage.getItem(seenKey(username)) === null) takeNewAchievements(username, stats);
  } catch {
    // Sem armazenamento: nada a guardar.
  }
}

/**
 * Conquistas alcançadas que ainda não foram comemoradas. Na primeira vez (nada guardado ainda) guarda
 * todas as atuais sem anunciar, para quem já usava o Shelf não receber uma fila de avisos antigos.
 */
export function takeNewAchievements(username, stats) {
  const done = achievementsFor(stats).filter((item) => item.done);
  let seen = null;
  try {
    seen = JSON.parse(window.localStorage.getItem(seenKey(username)) || "null");
  } catch {
    seen = null;
  }
  const fresh = Array.isArray(seen) ? done.filter((item) => !seen.includes(item.id)) : [];
  // Só acumula: se um número voltar a cair (livro apagado, página corrigida), a conquista não é comemorada de novo.
  const kept = new Set([...(Array.isArray(seen) ? seen : []), ...done.map((item) => item.id)]);
  try {
    window.localStorage.setItem(seenKey(username), JSON.stringify([...kept]));
  } catch {
    // Sem armazenamento (modo privado): só não comemora.
  }
  return fresh;
}
