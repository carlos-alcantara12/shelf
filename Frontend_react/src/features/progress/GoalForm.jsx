import { useState } from "react";

/** Metas: unidade da diária (minutos ou páginas), o valor por dia e os livros do ano. */
const UNITS = {
  MINUTES: { field: "target_minutes", label: "Minutos por dia", max: 1440 },
  PAGES: { field: "target_pages", label: "Páginas por dia", max: 2000 },
};

export default function GoalForm({ goal, onSave, onCancel }) {
  const [unit, setUnit] = useState(goal.goal_unit || "MINUTES");
  const [daily, setDaily] = useState({ MINUTES: String(goal.target_minutes), PAGES: String(goal.target_pages ?? 20) });
  const [books, setBooks] = useState(String(goal.target_books_year));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const config = UNITS[unit];

  async function submit(event) {
    event.preventDefault();
    const value = Number.parseInt(daily[unit], 10);
    const payload = { goal_unit: unit, [config.field]: value, target_books_year: Number.parseInt(books, 10) };
    if (!(value >= 1 && value <= config.max) || !(payload.target_books_year >= 1 && payload.target_books_year <= 365)) {
      setError(`Use de 1 a ${config.max} ${unit === "PAGES" ? "páginas" : "minutos"} por dia e de 1 a 365 livros por ano.`);
      return;
    }
    setSaving(true);
    try {
      await onSave(payload);
    } catch (saveError) {
      setError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <form className="prog-goal-form" onSubmit={submit}>
      <fieldset className="prog-goal-form__unit">
        <legend>Medir a meta diária em</legend>
        {Object.entries({ MINUTES: "Minutos", PAGES: "Páginas" }).map(([value, label]) => (
          <label key={value} className={unit === value ? "is-active" : ""}>
            <input type="radio" name="goal-unit" value={value} checked={unit === value} onChange={() => setUnit(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      <label>
        <span>{config.label}</span>
        <input type="number" inputMode="numeric" min="1" max={config.max} value={daily[unit]} onChange={(event) => setDaily((current) => ({ ...current, [unit]: event.target.value }))} />
        <small>Semana: {Number.parseInt(daily[unit], 10) * 7 || 0} {unit === "PAGES" ? "páginas" : "min"} (7 × a meta diária)</small>
      </label>
      <label>
        <span>Livros no ano</span>
        <input type="number" inputMode="numeric" min="1" max="365" value={books} onChange={(event) => setBooks(event.target.value)} />
      </label>
      <div className="prog-goal-form__actions">
        <button type="button" className="prog-ghost" onClick={onCancel}>Cancelar</button>
        <button type="submit" className="prog-solid" disabled={saving}>{saving ? "Salvando…" : "Salvar metas"}</button>
      </div>
      {error && <p className="prog-goal-form__error" role="alert">{error}</p>}
    </form>
  );
}
