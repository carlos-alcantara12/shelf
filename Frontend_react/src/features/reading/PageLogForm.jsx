import { useId, useState } from "react";
import "./page-log.css";

const number = (value) => Number(value).toLocaleString("pt-BR");
const today = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-DD no fuso local

/**
 * Registro de páginas (progresso e biblioteca), direto ao ponto: uma pergunta, a página em que a pessoa
 * parou (já preenchida com a atual, como no livro), − e + para ajustar, o efeito em uma linha e salvar.
 * Aceita correção para baixo e chama `onSave(page)` com a página final.
 */
export default function PageLogForm({ pagesRead, total, onSave, onCancel, lead = "Em que página você parou?", cancelLabel = "Cancelar", withDetails = true }) {
  const [value, setValue] = useState(String(pagesRead));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Leitura fora do app: em que dia foi, quanto tempo durou e o que ficou do trecho. Fechado por padrão.
  const [showDetails, setShowDetails] = useState(false);
  const [details, setDetails] = useState({ day: today(), minutes: "", note: "" });
  const id = useId();
  const minutes = Number.parseInt(details.minutes, 10) || 0;
  const hasExtras = minutes > 0 || details.note.trim() !== "";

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
    if (delta === 0 && !hasExtras) {
      onCancel();
      return;
    }
    if (details.day > today()) {
      setError("A data da leitura não pode estar no futuro.");
      return;
    }
    setSaving(true);
    try {
      await onSave(page, { recorded_on: details.day === today() ? null : details.day, minutes, note: details.note.trim() });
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
      {withDetails && (showDetails ? (
        <fieldset className="plf__details">
          <legend className="plf__sr-only">Detalhes da leitura</legend>
          <label>
            <span>Dia</span>
            <input type="date" value={details.day} max={today()} onChange={(event) => setDetails({ ...details, day: event.target.value })} />
          </label>
          <label>
            <span>Tempo (min)</span>
            <input type="number" inputMode="numeric" min={0} max={720} placeholder="—" value={details.minutes} onChange={(event) => setDetails({ ...details, minutes: event.target.value })} />
          </label>
          <label className="plf__note">
            <span>O que ficou deste trecho?</span>
            <textarea rows={2} maxLength={2000} placeholder="Uma ideia, uma citação, uma pergunta" value={details.note} onChange={(event) => setDetails({ ...details, note: event.target.value })} />
          </label>
        </fieldset>
      ) : (
        <button type="button" className="plf__more" onClick={() => setShowDetails(true)}>+ Dia, tempo e anotação</button>
      ))}
      {error && <p className="plf__error" role="alert">{error}</p>}
      <div className="plf__actions">
        <button type="button" className="plf__btn" onClick={onCancel}>{cancelLabel}</button>
        <button type="submit" className="plf__btn plf__btn--solid" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</button>
      </div>
    </form>
  );
}

/** Campos extras do registro, prontos para o corpo do PATCH em /library/<id>/ (só os preenchidos). */
export function detailsBody(details) {
  if (!details) return {};
  const body = {};
  if (details.recorded_on) body.recorded_on = details.recorded_on;
  if (details.minutes) body.minutes = details.minutes;
  if (details.note) body.note = details.note;
  return body;
}
