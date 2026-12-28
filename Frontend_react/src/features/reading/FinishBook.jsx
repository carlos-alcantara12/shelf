import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import BookCover from "@/components/BookCover";
import { useLibrary } from "@/app/LibraryContext";
import { apiRequest } from "@/lib/api";
import RatingInput from "./RatingInput";
import "./reading-history.css";
import "./finish-book.css";

const EVENT = "shelf:finished";
const today = () => new Date().toLocaleDateString("sv-SE");
const list = (data) => (Array.isArray(data) ? data : data?.results || []);

/** Avisa que um livro acabou de ser terminado: a tela de fim de livro abre por cima de qualquer página. */
export function announceFinished(entryId) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { entryId } }));
}

/** Fecha o livro: nota, impressões, data de término e o próximo da fila. Montado uma vez, no app logado. */
export default function FinishBook() {
  const [entryId, setEntryId] = useState(null);

  useEffect(() => {
    const open = (event) => setEntryId(event.detail.entryId);
    window.addEventListener(EVENT, open);
    return () => window.removeEventListener(EVENT, open);
  }, []);

  if (!entryId) return null;
  return <FinishDialog key={entryId} entryId={entryId} onClose={() => setEntryId(null)} />;
}

function FinishDialog({ entryId, onClose }) {
  const navigate = useNavigate();
  const { entries } = useLibrary();
  const entry = entries.find((item) => item.id === entryId);
  const next = entries.find((item) => item.status === "WANT_TO_READ") || entries.find((item) => item.status === "PAUSED");
  const [reading, setReading] = useState(null);
  const [draft, setDraft] = useState({ rating: null, thoughts: "", finished_on: today() });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const titleId = useId();

  useEffect(() => {
    apiRequest(`/readings/?entry=${entryId}`)
      .then((data) => {
        const done = list(data).filter((item) => item.status === "READ").sort((a, b) => b.id - a.id)[0];
        if (!done) return;
        setReading(done);
        setDraft({ rating: done.rating, thoughts: done.thoughts, finished_on: done.finished_on });
      })
      .catch((loadError) => setError(loadError.message));
  }, [entryId]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  async function save(event) {
    event.preventDefault();
    if (!reading) return onClose();
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/readings/${reading.id}/`, { method: "PATCH", body: JSON.stringify(draft) });
      onClose();
    } catch (saveError) {
      setError(saveError.message);
      setSaving(false);
    }
  }

  if (!entry) return null;
  const { title, author, cover_url: cover } = entry.book;
  return createPortal((
    <div className="fin-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <section className="fin" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="fin-head">
          <div className="fin-cover" aria-hidden="true">{cover ? <BookCover url={cover} alt="" /> : <span>{title.slice(0, 1)}</span>}</div>
          <div>
            <p className="fin-kicker">Livro terminado</p>
            <h2 id={titleId}>{title}</h2>
            <p className="fin-author">{author}</p>
          </div>
        </header>

        <form className="fin-form rh" onSubmit={save}>
          <RatingInput value={draft.rating} label="Sua nota para o livro" onChange={(rating) => setDraft({ ...draft, rating })} />
          <label className="rh-thoughts">
            <span>Impressões</span>
            <textarea rows={3} maxLength={4000} placeholder="O que ficou deste livro? Só você vê." value={draft.thoughts} onChange={(event) => setDraft({ ...draft, thoughts: event.target.value })} />
          </label>
          <label className="fin-date">
            <span>Terminou em</span>
            <input type="date" value={draft.finished_on} min={reading?.started_on} max={today()} onChange={(event) => setDraft({ ...draft, finished_on: event.target.value })} />
          </label>
          {error && <p className="rh-state" role="alert">{error}</p>}
          <div className="fin-actions">
            <button type="button" className="fin-btn" onClick={onClose} disabled={saving}>Agora não</button>
            <button type="submit" className="fin-btn fin-btn--solid" disabled={saving || !reading}>{saving ? "Salvando…" : "Salvar"}</button>
          </div>
        </form>

        <footer className="fin-next">
          {next ? (
            <>
              <span>Próximo da fila: <strong>{next.book.title}</strong></span>
              <button type="button" className="rh-link" onClick={() => { onClose(); navigate("/biblioteca", { state: { open: next.id } }); }}>Abrir na estante</button>
            </>
          ) : (
            <>
              <span>Sua fila está vazia.</span>
              <button type="button" className="rh-link" onClick={() => { onClose(); navigate("/catalogo"); }}>Escolher o próximo</button>
            </>
          )}
        </footer>
      </section>
    </div>
  ), document.body);
}
