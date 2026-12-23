import { useId, useState } from "react";
import NoteField from "@/features/notes/NoteField";
import { apiRequest } from "@/lib/api";
import "./page-log.css";

const number = (value) => Number(value).toLocaleString("pt-BR");

// Dois jeitos de contar a mesma coisa: quantas páginas leu agora, ou a página em que parou (como no livro).
const MODES = [
  { id: "add", label: "Li agora" },
  { id: "page", label: "Parei na página" },
];

/**
 * Registro de páginas usado no progresso e na biblioteca. Mostra antes de salvar como a página vai ficar,
 * aceita correção para baixo e chama `onSave(page)` com a página final.
 */
export default function PageLogForm({ pagesRead, total, onSave, onCancel, lead = "", initialMode = "add", cancelLabel = "Cancelar", bookId = null }) {
  const [mode, setMode] = useState(initialMode);
  const [value, setValue] = useState(initialMode === "page" ? String(pagesRead) : "");
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const previewId = useId();

  const typed = Number.parseInt(value, 10);
  const page = !Number.isFinite(typed) ? null : mode === "add" ? pagesRead + typed : typed;
  const delta = page === null ? null : page - pagesRead;
  const preview = page === null
    ? ""
    : delta > 0
      ? `+${number(delta)} ${delta === 1 ? "página" : "páginas"} · fica na pág. ${number(page)}${total ? ` de ${number(total)}` : ""}`
      : delta < 0
        ? `Corrige para a pág. ${number(page)} (${number(-delta)} a menos)`
        : "Sem mudança";

  function switchMode(next) {
    setMode(next);
    setValue(next === "page" ? String(pagesRead) : "");
    setError("");
  }

  async function submit(event) {
    event.preventDefault();
    if (page === null || page < 0 || (mode === "add" && typed <= 0) || (total && page > total)) {
      if (mode === "add") setError(total ? `Some de 1 a ${number(total - pagesRead)} páginas.` : "Informe quantas páginas leu.");
      else setError(total ? `Use um número de 0 a ${total}.` : "Use um número a partir de 0.");
      return;
    }
    const noteText = note.trim();
    if (delta === 0 && !noteText) {
      onCancel();
      return;
    }
    setSaving(true);
    try {
      // A anotação vai primeiro: quem salva as páginas costuma fechar este formulário logo depois.
      if (bookId && noteText) {
        await apiRequest("/reading-notes/", { method: "POST", body: JSON.stringify({ book: bookId, page, text: noteText }) });
        setNote("");
      }
      if (delta === 0) onCancel();
      else await onSave(page);
    } catch (saveError) {
      setError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <form className="plf" onSubmit={submit}>
      {lead && <p className="plf__lead">{lead}</p>}
      <div className="plf__modes" role="radiogroup" aria-label="Como registrar">
        {MODES.map((option) => (
          <button key={option.id} type="button" role="radio" aria-checked={mode === option.id} className={mode === option.id ? "is-active" : ""} onClick={() => switchMode(option.id)}>
            {option.label}
          </button>
        ))}
      </div>
      <label className="plf__label">
        <span>{mode === "add" ? "Quantas páginas você leu?" : "Em que página você parou?"}</span>
        <span className="plf__field">
          {mode === "add" && <small aria-hidden="true">+</small>}
          <input
            autoFocus
            type="number"
            inputMode="numeric"
            min={mode === "add" ? 1 : 0}
            max={total ? (mode === "add" ? total - pagesRead : total) : undefined}
            placeholder={mode === "add" ? "20" : undefined}
            value={value}
            onChange={(event) => { setValue(event.target.value); setError(""); }}
            aria-describedby={previewId}
          />
          {mode === "page" && total ? <small>de {number(total)}</small> : mode === "add" ? <small>pág.</small> : null}
        </span>
      </label>
      <p id={previewId} className="plf__preview" aria-live="polite">{preview}</p>
      {bookId && (noteOpen ? (
        <NoteField value={note} onChange={setNote} autoFocus />
      ) : (
        <button type="button" className="plf__note-toggle" onClick={() => setNoteOpen(true)}>+ O que ficou deste trecho?</button>
      ))}
      <div className="plf__actions">
        <button type="button" className="plf__btn" onClick={onCancel}>{cancelLabel}</button>
        <button type="submit" className="plf__btn plf__btn--solid" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</button>
      </div>
      {error && <p className="plf__error" role="alert">{error}</p>}
    </form>
  );
}
