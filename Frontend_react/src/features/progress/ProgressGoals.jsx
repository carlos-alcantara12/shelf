import { useState } from "react";
import { durationText } from "./ReadingChart";

const number = (value) => Number(value).toLocaleString("pt-BR");

function GoalForm({ goal, onSave, onCancel }) {
  const [minutes, setMinutes] = useState(String(goal.target_minutes));
  const [books, setBooks] = useState(String(goal.target_books_year));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    const payload = { target_minutes: Number.parseInt(minutes, 10), target_books_year: Number.parseInt(books, 10) };
    if (!(payload.target_minutes >= 1 && payload.target_minutes <= 1440) || !(payload.target_books_year >= 1 && payload.target_books_year <= 365)) {
      setError("Use de 1 a 1440 minutos por dia e de 1 a 365 livros por ano.");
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
      <label>
        <span>Minutos por dia</span>
        <input type="number" inputMode="numeric" min="1" max="1440" value={minutes} onChange={(event) => setMinutes(event.target.value)} />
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
 * Faixa de metas, discreta: sequência de dias, tempo do período contra a meta diária e o desafio do ano
 * com o ritmo (à frente ou atrás do esperado até hoje, como o "pace" do StoryGraph).
 */
export default function ProgressGoals({ goal, minutes, elapsedDays, periodNoun, streak, yearBooks, yearProgress, onSaveGoal }) {
  const [editing, setEditing] = useState(false);
  if (!goal) return null;

  const timeTarget = goal.target_minutes * elapsedDays;
  const timeDone = timeTarget ? Math.min(1, minutes / timeTarget) : 0;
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

  return (
    <section className="prog-goals" aria-label="Metas">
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
          <span>Tempo {periodNoun}</span>
          <span><strong>{durationText(minutes)}</strong> de {durationText(timeTarget)}</span>
        </div>
        <div className="prog-meter__bar is-time" role="progressbar" aria-label={`Tempo de leitura ${periodNoun}`} aria-valuemin={0} aria-valuemax={timeTarget} aria-valuenow={minutes}>
          <i style={{ width: `${timeDone * 100}%` }} />
        </div>
        <span className="prog-meter__note">{goal.target_minutes} min por dia</span>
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

      {editing ? (
        <GoalForm goal={goal} onSave={save} onCancel={() => setEditing(false)} />
      ) : (
        <button type="button" className="prog-ghost prog-goals__edit" onClick={() => setEditing(true)}>Ajustar metas</button>
      )}
    </section>
  );
}
