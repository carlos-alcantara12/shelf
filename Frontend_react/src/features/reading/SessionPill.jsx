import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLibrary } from "@/app/LibraryContext";
import { useReadingSession } from "@/app/ReadingSessionContext";
import { clockText } from "./QuickReading";
import "./session-pill.css";

/**
 * Mini cronômetro: com uma sessão andando, o tempo fica à vista em qualquer tela do app, com pausar,
 * voltar ao livro e encerrar. Some onde o relógio grande já aparece (o livro aberto, o Início).
 */
export default function SessionPill() {
  const { session, elapsed, paused, pause, resume, stop, review, bigClockShown } = useReadingSession();
  const { entries } = useLibrary();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!session || review || bigClockShown) return null;
  const entry = entries.find((item) => item.book.id === session.book);
  const title = entry?.book.title || "Leitura livre";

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

  return (
    <aside className={`session-pill${paused ? " is-paused" : ""}`} aria-label="Leitura em andamento">
      <button
        type="button"
        className="session-pill__book"
        onClick={() => navigate("/biblioteca", entry ? { state: { open: entry.id } } : undefined)}
        title={`Voltar ao livro: ${title}`}
      >
        <i className="session-pill__dot" aria-hidden="true" />
        <span className="session-pill__title">{title}</span>
        <span className="session-pill__time" role="timer" aria-live="off">
          {clockText(elapsed)}
          <span className="session-pill__sr">{paused ? ", pausada" : ", lendo"}</span>
        </span>
      </button>
      <button type="button" className="session-pill__icon" disabled={busy} onClick={() => run(paused ? resume : pause)} aria-label={paused ? "Retomar a leitura" : "Pausar a leitura"} title={paused ? "Retomar" : "Pausar"}>
        {paused ? (
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2" /><rect x="13.5" y="5" width="4" height="14" rx="1.2" /></svg>
        )}
      </button>
      <button type="button" className="session-pill__stop" disabled={busy} onClick={() => run(stop)}>Encerrar</button>
      {error && <p className="session-pill__error" role="alert">{error}</p>}
    </aside>
  );
}
