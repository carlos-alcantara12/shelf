import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLibrary } from "@/app/LibraryContext";
import { useReadingSession } from "@/app/ReadingSessionContext";
import { useToast } from "@/app/ToastContext";
import BookCover from "@/components/BookCover";
import { sessionClock } from "./QuickReading";
import "./session-pill.css";

// "▶ 24:12 · " ou "❚❚ 24:12 · " no começo do título da aba.
const TAB_PREFIX = /^(?:▶|❚❚) \S+ · /;

/**
 * Leitura à vista na aba do navegador: com uma sessão aberta, o título da aba começa pelo tempo, como nos
 * apps de foco, para quem troca de aba ainda ver que está lendo. As telas trocam o título ao navegar, então
 * o prefixo é reposto sempre que o título muda.
 */
function useSessionTabTitle(prefix) {
  useEffect(() => {
    const apply = () => {
      const next = prefix + document.title.replace(TAB_PREFIX, "");
      if (document.title !== next) document.title = next;
    };
    apply();
    const titleElement = document.querySelector("title");
    const observer = prefix && titleElement ? new MutationObserver(apply) : null;
    observer?.observe(titleElement, { childList: true, characterData: true, subtree: true });
    return () => {
      observer?.disconnect();
      document.title = document.title.replace(TAB_PREFIX, "");
    };
  }, [prefix]);
}

/**
 * Mini cronômetro: com uma sessão andando, a leitura fica à vista em qualquer tela do app, como o mini player
 * dos apps de música: capa, livro, o mesmo tempo do relógio grande, uma linha de progresso, pausar, voltar
 * ao livro e encerrar. Some onde o relógio grande já aparece (o livro aberto, o Início).
 */
export default function SessionPill() {
  const { session, elapsed, paused, pause, resume, stop, discard, review, bigClockShown } = useReadingSession();
  const { entries } = useLibrary();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [coverFailed, setCoverFailed] = useState(false);
  // Id da sessão cuja confirmação está aberta: outra sessão começa sem a pergunta.
  const [confirmingId, setConfirmingId] = useState(null);

  const clock = session ? sessionClock(session, elapsed) : null;
  useSessionTabTitle(clock ? `${paused ? "❚❚" : "▶"} ${clock.time} · ` : "");

  if (!session || review || bigClockShown) return null;
  const entry = entries.find((item) => item.book.id === session.book);
  const title = entry?.book.title || "Leitura livre";
  const cover = entry?.book.cover_url;
  let caption = "Lendo agora";
  if (paused) caption = "Leitura pausada";
  else if (clock.done) caption = `${session.target_minutes} min concluídos`;
  else if (clock.target) caption = `Lendo · sessão de ${session.target_minutes} min`;

  async function run(action) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  // Descartar pede confirmação no próprio cartão: o tempo some de vez.
  const throwAway = () =>
    run(async () => {
      await discard(session.id);
      setConfirmingId(null);
      notify({ title: "Sessão descartada", description: "Esse tempo não entrou na sua leitura. As anotações ficaram." });
    });

  if (confirmingId === session.id) {
    return (
      <aside className="session-pill is-confirming" role="alertdialog" aria-label="Descartar a sessão" aria-describedby="session-pill-confirm">
        <p id="session-pill-confirm" className="session-pill__confirm">
          <strong>Descartar esta sessão?</strong>
          <span>O tempo não entra na sua leitura.</span>
        </p>
        <button type="button" className="session-pill__stop" disabled={busy} onClick={() => setConfirmingId(null)}>Voltar</button>
        <button type="button" className="session-pill__danger" disabled={busy} onClick={throwAway} autoFocus>{busy ? "Descartando…" : "Descartar"}</button>
        {error && <p className="session-pill__error" role="alert">{error}</p>}
      </aside>
    );
  }

  return (
    <aside className={`session-pill${paused ? " is-paused" : ""}`} aria-label="Leitura em andamento">
      <button
        type="button"
        className="session-pill__book"
        onClick={() => navigate("/biblioteca", entry ? { state: { open: entry.id } } : undefined)}
        title={`Voltar ao livro: ${title}`}
      >
        <span className="session-pill__cover" aria-hidden="true">
          {cover && !coverFailed ? <BookCover url={cover} alt="" onFail={() => setCoverFailed(true)} /> : title.slice(0, 1)}
        </span>
        <span className="session-pill__text">
          <span className="session-pill__title">{title}</span>
          <span className="session-pill__caption">
            <i className="session-pill__dot" aria-hidden="true" />
            {caption}
          </span>
        </span>
        <span className="session-pill__time" role="timer" aria-live="off">
          {clock.time}
          <span className="session-pill__sr">{paused ? ", pausada" : clock.target && !clock.done ? " restantes" : ", lendo"}</span>
        </span>
      </button>
      <button type="button" className="session-pill__icon" disabled={busy} onClick={() => run(paused ? resume : pause)} aria-label={paused ? "Retomar a leitura" : "Pausar a leitura"} title={paused ? "Retomar" : "Pausar"}>
        {paused ? (
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2" /><rect x="13.5" y="5" width="4" height="14" rx="1.2" /></svg>
        )}
      </button>
      <button type="button" className="session-pill__stop session-pill__stop--quiet" disabled={busy} onClick={() => setConfirmingId(session.id)}>Descartar</button>
      <button type="button" className="session-pill__stop" disabled={busy} onClick={() => run(stop)}>Encerrar</button>
      {clock.target ? <i className="session-pill__progress" style={{ transform: `scaleX(${clock.progress})` }} aria-hidden="true" /> : null}
      {error && <p className="session-pill__error" role="alert">{error}</p>}
    </aside>
  );
}
