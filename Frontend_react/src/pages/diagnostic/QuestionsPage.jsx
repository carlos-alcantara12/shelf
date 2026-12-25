import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import TopicIcon from "@/components/TopicIcon";
import { Button, Heading } from "@/design-system";
import { evaluateProfile, fetchNextQuestion, fetchQuestions, getAutoAdvance, levelInfo, setAutoAdvance } from "@/lib/diagnostic";
import DiagnosticLayout from "./DiagnosticLayout";
import ExplainDialog from "./ExplainDialog";
import { ProfileSummary } from "./ProfileReport";
import QuestionInput from "./QuestionInput";
import { useDraft } from "./useDraft";

const BLOCK_SIZE = 10;
const SEGMENT_SIZE = 4;
const MULTIPLE = ["checklist", "pick3", "text"];
const INSTANT = ["single", "scale"];
const AUTO_ADVANCE_DELAY = 280;

/** A pergunta já pode seguir? Perguntas de lista com mínimo 0 e de texto sempre podem. */
function isReady(question, value) {
  switch (question.type) {
    case "single":
      return typeof value === "string";
    case "scale":
      return Number.isInteger(value);
    case "checklist":
    case "pick3":
      return question.min_choices === 0 || (Array.isArray(value) && value.length >= question.min_choices);
    case "text":
      return true;
    default:
      return false;
  }
}

const sameAnswer = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Caminho já percorrido; rascunhos antigos (sem `path`) seguem a ordem das perguntas respondidas. */
const pathOf = (draft) => (Array.isArray(draft?.path) ? draft.path : Object.keys(draft?.answers || {}).sort());

/**
 * Teste adaptativo, uma pergunta por tela: a cada resposta o servidor escolhe a próxima (e diz por quê).
 * A cada 10 perguntas, um resumo do perfil até ali. Voltar e mudar uma resposta refaz o caminho a partir dela.
 */
export default function QuestionsPage() {
  const navigate = useNavigate();
  const { draft, update, clear } = useDraft();
  const [bank, setBank] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [index, setIndex] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const [nextError, setNextError] = useState("");
  const [checkpoint, setCheckpoint] = useState(null);
  const [explainOpen, setExplainOpen] = useState(false);
  const [autoAdvance, setAutoAdvanceState] = useState(getAutoAdvance);
  const timerRef = useRef(null);
  const level = draft?.level;
  const total = level ? levelInfo(level).questions : 0;
  const path = pathOf(draft);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError("");
    fetchQuestions(controller.signal)
      .then(setBank)
      .catch((error) => {
        if (error.name !== "AbortError") setLoadError(error.message);
      });
    return () => controller.abort();
  }, [attempt]);

  // Não deixa um avanço automático pendente "vazar" para outra pergunta.
  useEffect(() => () => window.clearTimeout(timerRef.current), [index]);

  const byId = useMemo(() => {
    const map = {};
    bank?.blocks.forEach((block) => block.questions.forEach((question) => (map[question.id] = { ...question, blockTitle: block.title })));
    return map;
  }, [bank]);

  // Ao abrir: descarta rascunhos de outra versão do banco e retoma de onde a pessoa parou.
  useEffect(() => {
    if (!bank || !draft || index !== null) return;
    if (draft.bankVersion && draft.bankVersion !== bank.version) {
      clear();
      return;
    }
    const known = pathOf(draft).filter((id) => byId[id]);
    // Sem passo salvo, retoma na primeira pergunta do caminho ainda sem resposta (pulada conta como respondida):
    // uma pergunta escolhida e deixada sem resposta não pode ser saltada, senão o caminho fica sem a próxima.
    const firstOpen = known.findIndex((id) => draft.answers?.[id] === undefined);
    const resume = firstOpen === -1 ? known.length : firstOpen;
    const saved = Number.isInteger(draft.step) ? Math.min(draft.step, resume) : resume;
    update({ bankVersion: bank.version, path: known });
    setIndex(saved);
  }, [bank, byId, draft, index, update, clear]);

  // No fim do caminho: pede ao servidor a próxima pergunta, escolhida a partir das respostas.
  const needsNext = bank && index !== null && !checkpoint && index >= path.length;
  const answersKey = JSON.stringify(draft?.answers || {});
  useEffect(() => {
    if (!needsNext) return undefined;
    const controller = new AbortController();
    setChoosing(true);
    setNextError("");
    fetchNextQuestion({ level, answers: JSON.parse(answersKey) }, controller.signal)
      .then((step) => {
        setChoosing(false);
        if (step.done) {
          update({ step: null });
          navigate("/diagnostico/resultado", { replace: true });
          return;
        }
        const id = step.question.id;
        update((current) => ({
          path: [...pathOf(current).filter((item) => item !== id), id],
          reasons: { ...current.reasons, [id]: { reason: step.question.reason, phase: step.phase } },
        }));
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setChoosing(false);
        setNextError(error.message);
      });
    return () => controller.abort();
  }, [needsNext, level, answersKey, attempt, update, navigate]);

  if (!draft) return <Navigate to="/diagnostico" replace />;

  function goTo(next) {
    setIndex(next);
    update({ step: next });
  }

  function finishAnswer(questionId, value) {
    window.clearTimeout(timerRef.current);
    const previous = draft.answers[questionId];
    const withoutPending = (stash) => {
      const rest = { ...stash };
      delete rest[questionId];
      return rest;
    };
    const position = path.indexOf(questionId);
    const changed = previous !== undefined && !sameAnswer(previous, value);

    // Vindo da revisão: só corrige a resposta e volta ao resultado.
    if (draft.editing) {
      update((current) => ({ answers: { ...current.answers, [questionId]: value }, stash: withoutPending(current.stash), editing: false, step: null }));
      navigate("/diagnostico/resultado");
      return;
    }

    // Mudou uma resposta antiga: as perguntas seguintes foram escolhidas pela resposta velha, então o caminho
    // recomeça daqui. O que já tinha sido respondido fica guardado para pré-preencher, se a pergunta voltar.
    if (changed && position < path.length - 1) {
      const dropped = path.slice(position + 1);
      update((current) => {
        const answers = { ...current.answers, [questionId]: value };
        const stash = withoutPending(current.stash);
        dropped.forEach((id) => {
          if (answers[id] !== undefined) stash[id] = answers[id];
          delete answers[id];
        });
        return { answers, stash, path: path.slice(0, position + 1), step: position + 1 };
      });
      setIndex(position + 1);
      return;
    }

    const next = position + 1;
    update((current) => ({ answers: { ...current.answers, [questionId]: value }, stash: withoutPending(current.stash), step: next }));
    if (next >= total) {
      navigate("/diagnostico/resultado");
    } else if (next % BLOCK_SIZE === 0 && next >= path.length) {
      openCheckpoint({ ...draft.answers, [questionId]: value }, next);
    } else {
      setIndex(next);
    }
  }

  function openCheckpoint(answers, next) {
    setIndex(next);
    setCheckpoint({ status: "loading", next, result: null, message: "" });
    evaluateProfile({ level, answers })
      .then((result) => setCheckpoint({ status: "ready", next, result, message: "" }))
      .catch((error) => setCheckpoint({ status: "error", next, result: null, message: error.message }));
  }

  if (loadError) {
    return (
      <DiagnosticLayout progress={0} progressLabel="Progresso do questionário">
        <div className="dg-panel" role="alert">
          <Heading level={1} size="h2">Não foi possível carregar as perguntas</Heading>
          <p className="dg-lead">{loadError}</p>
          <Button onClick={() => setAttempt((value) => value + 1)}>Tentar de novo</Button>
        </div>
      </DiagnosticLayout>
    );
  }

  const segments = Math.max(1, Math.ceil(total / SEGMENT_SIZE));

  if (checkpoint) {
    const block = Math.ceil(checkpoint.next / BLOCK_SIZE);
    return (
      <DiagnosticLayout progress={checkpoint.next / total} segments={segments} progressLabel="Progresso do questionário">
        <div className="dg-panel dg-checkpoint" key="checkpoint">
          <p className="dg-eyebrow">Etapa {block} concluída</p>
          <Heading level={1} size="h2">Seu perfil até agora</Heading>
          {checkpoint.status === "loading" && <p className="dg-lead" role="status">Montando o seu perfil…</p>}
          {checkpoint.status === "error" && <p className="dg-lead" role="alert">{checkpoint.message}</p>}
          {checkpoint.status === "ready" && <ProfileSummary result={checkpoint.result} />}
          <p className="dg-adaptive-note">
            <TopicIcon name="compass" />
            As próximas perguntas foram escolhidas a partir do que você respondeu até aqui.
          </p>
          <div className="dg-actions">
            <Button onClick={() => setCheckpoint(null)}>Continuar ({total - checkpoint.next} perguntas restantes)</Button>
            <Button variant="ghost" onClick={() => navigate("/diagnostico/resultado")}>Ver resultado agora</Button>
          </div>
        </div>
      </DiagnosticLayout>
    );
  }

  const question = index !== null && index < path.length ? byId[path[index]] : null;

  if (!question) {
    return (
      <DiagnosticLayout progress={(index ?? 0) / (total || 1)} segments={segments} progressLabel="Progresso do questionário">
        <div className="dg-panel" role={nextError ? "alert" : "status"} aria-live="polite">
          {nextError ? (
            <>
              <Heading level={1} size="h2">Não foi possível escolher a próxima pergunta</Heading>
              <p className="dg-lead">{nextError}</p>
              <div className="dg-actions">
                <Button onClick={() => setAttempt((value) => value + 1)}>Tentar de novo</Button>
                <Button variant="ghost" onClick={() => navigate("/diagnostico/resultado")}>Ver resultado com o que já respondi</Button>
              </div>
            </>
          ) : (
            <p className="dg-lead dg-thinking">{choosing || !bank ? "Escolhendo a próxima pergunta para você…" : "Preparando as perguntas…"}</p>
          )}
        </div>
      </DiagnosticLayout>
    );
  }

  const stored = draft.answers[question.id];
  const value = stored === undefined ? draft.stash?.[question.id] : stored;
  const instant = INSTANT.includes(question.type);
  const percent = Math.round((index / total) * 100);
  const why = draft.reasons?.[question.id];

  function setAnswer(next) {
    update((current) => ({ answers: { ...current.answers, [question.id]: next } }));
  }

  function handleChange(next) {
    const position = path.indexOf(question.id);
    const rewrites = !draft.editing && stored !== undefined && !sameAnswer(stored, next) && position < path.length - 1;
    // Mudar uma resposta antiga refaz o caminho: isso acontece só ao confirmar, nunca sozinho.
    if (!rewrites) setAnswer(next);
    else update((current) => ({ stash: { ...current.stash, [question.id]: next } }));
    if (autoAdvance && instant && !rewrites) {
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => finishAnswer(question.id, next), AUTO_ADVANCE_DELAY);
    }
  }

  const pending = draft.stash?.[question.id];
  const shown = stored !== undefined && pending !== undefined && !sameAnswer(stored, pending) ? pending : value;
  const willRewrite = !draft.editing && stored !== undefined && !sameAnswer(stored, shown) && index < path.length - 1;

  function advance() {
    if (!isReady(question, shown)) return;
    const final = shown === undefined || shown === null ? (MULTIPLE.includes(question.type) ? [] : shown) : shown;
    finishAnswer(question.id, final);
  }

  function skip() {
    finishAnswer(question.id, null);
  }

  function back() {
    window.clearTimeout(timerRef.current);
    // Uma troca não confirmada de resposta antiga é descartada.
    if (stored !== undefined && pending !== undefined) {
      update((current) => {
        const stash = { ...current.stash };
        delete stash[question.id];
        return { stash };
      });
    }
    if (draft.editing) {
      update({ editing: false });
      navigate("/diagnostico/revisar");
    } else if (index === 0) {
      navigate("/diagnostico");
    } else {
      goTo(index - 1);
    }
  }

  function toggleAutoAdvance(enabled) {
    setAutoAdvanceState(enabled);
    setAutoAdvance(enabled);
  }

  return (
    <DiagnosticLayout progress={index / total} segments={segments} progressLabel="Progresso do questionário">
      <form
        className="dg-question"
        key={question.id}
        onSubmit={(event) => {
          event.preventDefault();
          advance();
        }}
      >
        <div className="dg-meta">
          <span>
            Pergunta <strong>{index + 1}</strong> de {total}
            <span className="dg-meta__phase">{why?.phase || question.blockTitle}</span>
          </span>
          <span>{percent}% concluído</span>
        </div>

        {/* A cor do tema da pergunta pinta o cartão e as respostas escolhidas. */}
        <article className="dg-card" data-number={String(index + 1).padStart(2, "0")} style={{ "--axis": `var(--axis-${question.topic.color})` }}>
          <div className="dg-card__chips">
            <span className="dg-topic">
              <span className="dg-topic__icon"><TopicIcon name={question.topic.icon} /></span>
              {question.topic.label}
            </span>
            {question.explain && (
              <button type="button" className="dg-explain-chip" onClick={() => setExplainOpen(true)}>
                <TopicIcon name="compass" />
                Entenda
              </button>
            )}
          </div>
          <Heading level={1} size="h1" className="dg-question__text">
            {question.text}
          </Heading>
          {question.hint && <p className="dg-hint">{question.hint}</p>}
          <QuestionInput question={question} value={shown} onChange={handleChange} />
          {why?.reason && (
            <p className="dg-why">
              <span className="dg-why__label">Por que esta pergunta</span>
              {why.reason}
            </p>
          )}
          {willRewrite && (
            <p className="dg-why dg-why--warn" role="status">
              Mudar esta resposta refaz as perguntas seguintes, para que elas combinem com a nova escolha.
            </p>
          )}
        </article>

        <nav className="dg-nav" aria-label="Navegação do questionário">
          <Button type="button" variant="ghost" onClick={back}>
            Voltar
          </Button>
          {instant ? (
            <label className="dg-switch">
              <input type="checkbox" role="switch" checked={autoAdvance} onChange={(event) => toggleAutoAdvance(event.target.checked)} />
              <span className="dg-switch__track" aria-hidden="true" />
              Avançar ao responder
            </label>
          ) : (
            <span />
          )}
          <div className="dg-nav__right">
            <button type="button" className="dg-linkbutton" onClick={skip}>
              Prefiro não responder
            </button>
            <Button type="submit" disabled={!isReady(question, shown)}>
              {draft.editing ? "Salvar resposta" : index + 1 === total ? "Ver resultado" : "Continuar"}
            </Button>
          </div>
        </nav>
      </form>
      {explainOpen && question.explain && <ExplainDialog explain={question.explain} onClose={() => setExplainOpen(false)} />}
    </DiagnosticLayout>
  );
}
