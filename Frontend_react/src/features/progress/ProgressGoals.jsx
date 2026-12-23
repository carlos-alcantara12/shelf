import { useState } from "react";
import { durationText } from "./format";

const number = (value) => Number(value).toLocaleString("pt-BR");

const UNITS = {
  MINUTES: { field: "target_minutes", label: "Minutos por dia", max: 1440 },
  PAGES: { field: "target_pages", label: "Páginas por dia", max: 2000 },
};

function GoalForm({ goal, onSave, onCancel }) {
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

/**
 * Resumo da semana no topo do progresso: anel da meta até hoje, os 7 dias (leu / bateu a meta),
 * sequência de dias e o desafio do ano com o ritmo (à frente ou atrás do esperado até hoje).
 */
const DAY_LETTERS = ["S", "T", "Q", "Q", "S", "S", "D"];
const DAY_NAMES = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

export default function ProgressGoals({ goal, minutes, pages = 0, days = [], elapsedDays, streak, yearBooks, yearProgress, onSaveGoal }) {
  const [editing, setEditing] = useState(false);
  if (!goal) return null;

  // Uma regra só: a meta até hoje é a diária vezes os dias já passados da semana; a da semana cheia, vezes 7.
  const byPages = goal.goal_unit === "PAGES";
  const daily = byPages ? goal.target_pages : goal.target_minutes;
  const done = byPages ? pages : minutes;
  const show = (value) => (byPages ? `${number(value)} ${value === 1 ? "página" : "páginas"}` : durationText(value));
  const timeTarget = daily * elapsedDays;
  const timeDone = timeTarget ? Math.min(1, done / timeTarget) : 0;
  const expected = goal.target_books_year * yearProgress;
  const pace = Math.round((yearBooks - expected) * 10) / 10;
  const paceBooks = Math.round(Math.abs(pace));
  // Sem nenhum livro concluído ainda, mostrar "atrás do ritmo" só desanima: a frase vira um convite.
  const paceText = yearBooks === 0
    ? "Conclua o primeiro livro para medir o ritmo"
    : Math.abs(pace) < 0.5 ? "No ritmo da meta" : `${paceBooks} ${paceBooks === 1 ? "livro" : "livros"} ${pace > 0 ? "à frente" : "atrás"} do ritmo`;
  const yearDone = Math.min(1, yearBooks / goal.target_books_year);

  async function save(payload) {
    await onSaveGoal(payload);
    setEditing(false);
  }

  const R = 52;
  const ring = 2 * Math.PI * R;
  const goalKey = byPages ? "pages" : "minutes";
  const remaining = Math.max(0, timeTarget - done);

  return (
    <section className="prog-week" aria-label="Resumo da semana">
      <div className="prog-week__ring">
        <svg viewBox="0 0 120 120" role="img" aria-label={`${show(done)} de ${show(timeTarget)} da meta até hoje`}>
          <circle className="prog-week__track" cx="60" cy="60" r={R} />
          <circle className="prog-week__fill" cx="60" cy="60" r={R} strokeDasharray={ring} strokeDashoffset={ring * (1 - timeDone)} />
        </svg>
        <div className="prog-week__value" aria-hidden="true">
          <strong>{byPages ? number(done) : durationText(done)}</strong>
          <span>de {byPages ? number(timeTarget) : durationText(timeTarget)}{byPages ? " pág." : ""}</span>
        </div>
      </div>

      <div className="prog-week__main">
        <p className="prog-week__title">
          {timeDone >= 1 ? "Meta da semana em dia" : remaining ? `Faltam ${show(remaining)} para a meta até hoje` : "Comece a semana"}
        </p>
        <p className="prog-week__sub">{show(daily)} por dia · {show(daily * 7)} na semana cheia</p>
        <ol className="prog-days" aria-label="Dias da semana">
          {days.map((day, index) => {
            const value = day[goalKey] || 0;
            // Qualquer leitura conta como "leu" (páginas ou tempo); "meta" é só na unidade escolhida.
            const readAny = (day.pages || 0) > 0 || (day.minutes || 0) > 0;
            const state = index >= elapsedDays ? "future" : value >= daily ? "met" : readAny ? "read" : "empty";
            const label = { met: "meta batida", read: "leu", empty: "sem leitura", future: "ainda não chegou" }[state];
            return (
              <li key={index} className={`is-${state}${index === elapsedDays - 1 ? " is-today" : ""}`} title={`${DAY_NAMES[index]}: ${label}${value ? ` (${show(value)})` : ""}`}>
                <span aria-hidden="true">{DAY_LETTERS[index]}</span>
                <i aria-hidden="true" />
                <small className="prog-sr-only">{DAY_NAMES[index]}: {label}</small>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="prog-week__side">
      <div className={`prog-streak-badge${streak.current > 0 ? " is-on" : ""}`}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21c-3.9 0-6.5-2.6-6.5-6.1 0-3.2 2.3-5 3.6-7.4.4 1.6 1.3 2.6 2.4 3.1C11.3 7.4 12.6 4.6 15.4 3c-.5 3 1.4 4.6 2.6 6.6.8 1.3 1.5 2.9 1.5 4.9 0 3.9-3 6.5-7.5 6.5Z" /></svg>
        <div>
          <strong>{streak.current} {streak.current === 1 ? "dia seguido" : "dias seguidos"}</strong>
          <span>
            {streak.current > 0 && !streak.read_today ? "Leia hoje para manter · " : ""}
            recorde de {streak.best} {streak.best === 1 ? "dia" : "dias"}
          </span>
        </div>
      </div>

      <div className="prog-meter">
        <div className="prog-meter__head">
          <span>Desafio {new Date().getFullYear()}</span>
          <span><strong>{number(yearBooks)}</strong> de {number(goal.target_books_year)} livros</span>
        </div>
        <div className="prog-meter__bar is-books" role="progressbar" aria-label="Desafio de livros do ano" aria-valuemin={0} aria-valuemax={goal.target_books_year} aria-valuenow={yearBooks}>
          <i style={{ width: `${yearDone * 100}%` }} />
          <b style={{ left: `${Math.min(1, yearProgress) * 100}%` }} title="Onde você deveria estar hoje" />
        </div>
        <span className={`prog-meter__note${yearBooks && pace >= 0.5 ? " is-ahead" : yearBooks && pace <= -0.5 ? " is-behind" : ""}`}>{paceText}</span>
      </div>
      {!editing && <button type="button" className="prog-link prog-week__edit" onClick={() => setEditing(true)}>Ajustar metas</button>}
      </div>

      {editing && <GoalForm goal={goal} onSave={save} onCancel={() => setEditing(false)} />}
    </section>
  );
}
