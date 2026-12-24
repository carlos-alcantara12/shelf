import { hasReading, metGoal } from "./days";
import "./month-calendar.css";

const WEEKDAYS = ["S", "T", "Q", "Q", "S", "S", "D"];
const WEEKDAY_NAMES = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];

/**
 * Mês em grade (segunda a domingo). `days` tem um item por dia do mês (pages, minutes, books), na ordem.
 * Cada dia mostra se a meta foi batida, se houve leitura sem bater a meta, ou nada; hoje tem um anel.
 */
export default function MonthCalendar({ year, month, days, goal, highlight = null }) {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // dias vazios antes do dia 1
  const now = new Date();
  const isThisMonth = now.getFullYear() === year && now.getMonth() === month;
  const label = (day) => {
    const date = new Date(year, month, day);
    return `${WEEKDAY_NAMES[(date.getDay() + 6) % 7]}, ${day}`;
  };

  return (
    <div className="mcal">
      <div className="mcal-grid" role="grid" aria-label={first.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}>
        {WEEKDAYS.map((letter, index) => (
          <span key={`h${index}`} className="mcal-head" aria-hidden="true">{letter}</span>
        ))}
        {Array.from({ length: lead }, (_, index) => <span key={`e${index}`} aria-hidden="true" />)}
        {days.map((day, index) => {
          const number = index + 1;
          const future = isThisMonth && number > now.getDate();
          const today = isThisMonth && number === now.getDate();
          const met = metGoal(day, goal);
          const read = hasReading(day);
          const inRange = highlight ? number >= highlight[0] && number <= highlight[1] : false;
          const state = met ? "meta batida" : read ? "leu, sem meta" : future ? "ainda não chegou" : "sem leitura";
          return (
            <span
              key={number}
              role="gridcell"
              className={`mcal-day${met ? " is-met" : read ? " is-read" : ""}${today ? " is-today" : ""}${future ? " is-future" : ""}${inRange ? " is-range" : ""}`}
              title={`${label(number)}: ${state}`}
              aria-label={`${label(number)}: ${state}`}
            >
              {number}
            </span>
          );
        })}
      </div>
      <p className="mcal-legend">
        <span><i className="is-met" />Meta batida</span>
        <span><i className="is-read" />Leu, sem meta</span>
        <span><i className="is-today" />Hoje</span>
      </p>
    </div>
  );
}
