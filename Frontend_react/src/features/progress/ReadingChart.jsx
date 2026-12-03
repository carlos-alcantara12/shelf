import { useState } from "react";

const W = 1000;
const H = 260;
const TOP = 34; // espaço para o rótulo do maior valor
const BASE = 214;
const LABEL_Y = 246;

const number = (value) => Number(value).toLocaleString("pt-BR");
export const durationText = (minutes) => (minutes >= 60 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}` : `${minutes} min`);
export const formatMetric = (metric, value) => (metric === "minutes" ? durationText(value) : number(value));

const NOUNS = { pages: ["página", "páginas"], minutes: null, books: ["livro concluído", "livros concluídos"] };
const describe = (metric, value) => (metric === "minutes" ? durationText(value) : `${number(value)} ${NOUNS[metric][value === 1 ? 0 : 1]}`);

/**
 * Barras do período, no espírito de "data-ink" (Tufte): sem eixo vertical, grade ou legenda. Só a linha de base,
 * os rótulos de tempo e o valor do maior dia escrito sobre a barra. O resto aparece ao passar o mouse.
 * Barras e não curva: são contagens por dia, e uma curva suavizada inventaria leitura entre um dia e outro.
 */
export default function ReadingChart({ items, metric = "pages", unitName = "dia", futureFrom = null }) {
  const [hover, setHover] = useState(null);
  const count = items.length;
  if (!count) return null;

  const values = items.map((item) => item[metric] || 0);
  const max = Math.max(...values, 0);
  const slot = W / count;
  const barWidth = Math.max(5, Math.min(40, slot * 0.46));
  const xOf = (i) => slot * i + slot / 2;
  const heightOf = (value) => (max > 0 ? (value / max) * (BASE - TOP) : 0);
  const peak = max > 0 ? values.indexOf(max) : -1;
  const isFuture = (i) => futureFrom !== null && i >= futureFrom;
  const labelEvery = count > 14 ? 7 : 1;
  const shown = hover ?? peak;

  function onMove(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.floor((((event.clientX - box.left) / box.width) * W) / slot);
    setHover(index >= 0 && index < count && !isFuture(index) ? index : null);
  }

  const dayName = (label) => (unitName === "dia" && /^\d+$/.test(label) ? `dia ${label}` : label);

  return (
    <svg
      className="prog-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`${items.map((item, i) => `${dayName(item.label)}: ${isFuture(i) ? "ainda não chegou" : describe(metric, values[i])}`).join("; ")}`}
      onPointerMove={onMove}
      onPointerLeave={() => setHover(null)}
    >
      <line x1="0" x2={W} y1={BASE + 0.5} y2={BASE + 0.5} className="prog-baseline" />

      {items.map((item, i) => {
        if (isFuture(i) || values[i] <= 0) return null;
        const height = Math.max(3, heightOf(values[i]));
        return (
          <rect
            key={`${metric}-${i}`}
            x={xOf(i) - barWidth / 2}
            y={BASE - height}
            width={barWidth}
            height={height}
            rx={Math.min(4, barWidth / 4)}
            className={`prog-bar${i === shown ? " is-on" : ""}`}
            style={{ "--i": i }}
          />
        );
      })}

      {shown >= 0 && values[shown] > 0 && (
        <text x={xOf(shown)} y={BASE - Math.max(3, heightOf(values[shown])) - 12} textAnchor="middle" className="prog-value">
          {formatMetric(metric, values[shown])}
        </text>
      )}

      {items.map((item, i) => {
        const near = hover !== null && i !== hover && Math.abs(i - hover) * slot < 60;
        if (!(i === hover || ((i % labelEvery === 0 || i === count - 1) && !near))) return null;
        return (
          <text key={i} x={xOf(i)} y={LABEL_Y} textAnchor="middle" className={`prog-axis${isFuture(i) ? " is-future" : ""}${i === hover ? " is-on" : ""}`}>
            {item.label}
          </text>
        );
      })}
    </svg>
  );
}
