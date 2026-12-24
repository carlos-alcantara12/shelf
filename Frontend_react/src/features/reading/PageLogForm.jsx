import { useId, useState } from "react";
import "./page-log.css";

const number = (value) => Number(value).toLocaleString("pt-BR");

/**
 * Registro de páginas (progresso e biblioteca), direto ao ponto: uma pergunta, a página em que a pessoa
 * parou (já preenchida com a atual, como no livro), − e + para ajustar, o efeito em uma linha e salvar.
 * Aceita correção para baixo e chama `onSave(page)` com a página final.
 */
export default function PageLogForm({ pagesRead, total, onSave, onCancel, lead = "Em que página você parou?", cancelLabel = "Cancelar" }) {
  const [value, setValue] = useState(String(pagesRead));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const id = useId();

  const typed = Number.parseInt(value, 10);
  const page = Number.isFinite(typed) ? typed : null;
  const valid = page !== null && page >= 0 && (!total || page <= total);
  const delta = valid ? page - pagesRead : 0;
  let result = "\u00a0";
  if (valid && delta > 0) result = `+${number(delta)} ${delta === 1 ? "página" : "páginas"}${total && page === total ? " · livro terminado" : ""}`;
  else if (valid && delta < 0) result = `Corrige ${number(-delta)} ${delta === -1 ? "página" : "páginas"} para trás`;

  const step = (by) => {
    const base = page ?? pagesRead;
    setValue(String(Math.max(0, total ? Math.min(total, base + by) : base + by)));
    setError("");
  };

  async function submit(event) {
    event.preventDefault();
    if (!valid) {
      setError(total ? `Use uma página de 0 a ${number(total)}.` : "Use uma página a partir de 0.");
      return;
    }
    if (delta === 0) {
      onCancel();
      return;
    }
    setSaving(true);
    try {
      await onSave(page);
    } catch (saveError) {
      setError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <form className="plf" onSubmit={submit}>
      <label className="plf__lead" htmlFor={`${id}-page`}>{lead}</label>
      <div className="plf__stepper">
        <button type="button" aria-label="Uma página a menos" onClick={() => step(-1)}>−</button>
        <span className="plf__field">
          <input
            id={`${id}-page`}
            autoFocus
            type="number"
            inputMode="numeric"
            min={0}
            max={total || undefined}
            value={value}
            onFocus={(event) => event.target.select()}
            onChange={(event) => { setValue(event.target.value); setError(""); }}
            aria-describedby={`${id}-result`}
          />
          {total ? <small>de {number(total)}</small> : null}
        </span>
        <button type="button" aria-label="Uma página a mais" onClick={() => step(1)}>+</button>
      </div>
      <p id={`${id}-result`} className="plf__result" aria-live="polite">{result}</p>
      {error && <p className="plf__error" role="alert">{error}</p>}
      <div className="plf__actions">
        <button type="button" className="plf__btn" onClick={onCancel}>{cancelLabel}</button>
        <button type="submit" className="plf__btn plf__btn--solid" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</button>
      </div>
    </form>
  );
}
