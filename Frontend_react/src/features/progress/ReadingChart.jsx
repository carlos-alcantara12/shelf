import { useEffect, useState } from "react";

const H = 290;
const TOP = 52; // espaço para o rótulo do pico
const BASE = 236;
const LABEL_Y = 266;

const number = (value) => Number(value).toLocaleString("pt-BR");
export const durationText = (minutes) => (minutes >= 60 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}` : `${minutes} min`);
export const formatMetric = (metric, value) => (metric === "minutes" ? durationText(value) : number(value));

const NOUNS = { pages: ["página", "páginas"], books: ["livro", "livros"] };
const describe = (metric, value) => (metric === "minutes" ? durationText(value) : `${number(value)} ${NOUNS[metric][value === 1 ? 0 : 1]}`);

/** Em telas estreitas o desenho usa uma largura menor, para o texto não encolher junto com o gráfico. */
function useNarrow() {
  const query = "(max-width: 720px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const onChange = () => setNarrow(list.matches);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, []);
  return narrow;
}

/**
 * Gráfico do período, inspirado em bullet charts (Stephen Few) e no "data-ink" de Tufte:
 * - barra = o período atual; o traço escuro sobre cada barra = o mesmo dia (ou mês) do período anterior;
 * - linha tracejada = a meta diária de tempo (só na métrica Tempo);
 * - o pico vem escrito sobre a barra; o resto aparece ao passar o mouse ou com as setas do teclado.
 * Barras e não curva: são contagens por dia, e uma curva suavizada inventaria leitura entre um dia e outro.
 */
export default function ReadingChart({ items, previous = [], metric = "pages", unitName = "dia", futureFrom = null, goalLine = 0 }) {
  const [hover, setHover] = useState(null);
  const W = useNarrow() ? 440 : 1000;
  const count = items.length;
  if (!count) return null;

  const values = items.map((item) => item[metric] || 0);
  const before = items.map((_, i) => previous[i]?.[metric] ?? null);
  const max = Math.max(...values, ...before.filter((value) => value !== null), goalLine, 0);
  const top = max > 0 ? max * 1.04 : 1;
  const slot = W / count;
  const barWidth = Math.max(5, Math.min(38, slot * 0.46));
  const xOf = (i) => slot * i + slot / 2;
  const yOf = (value) => BASE - (value / top) * (BASE - TOP);
  const peak = Math.max(...values) > 0 ? values.indexOf(Math.max(...values)) : -1;
  const isFuture = (i) => futureFrom !== null && i >= futureFrom;
  const labelEvery = count > 14 ? 7 : 1;
  const focus = hover ?? peak;
  const dayName = (label) => (unitName === "dia" && /^\d+$/.test(label) ? `dia ${label}` : label);

  function onMove(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.floor((((event.clientX - box.left) / box.width) * W) / slot);
    setHover(index >= 0 && index < count && !isFuture(index) ? index : null);
  }

  function onKeyDown(event) {
    const last = futureFrom ?? count;
    if (event.key === "ArrowRight") setHover((value) => Math.min(last - 1, (value ?? -1) + 1));
    else if (event.key === "ArrowLeft") setHover((value) => Math.max(0, (value ?? last) - 1));
    else if (event.key === "Escape") setHover(null);
    else return;
    event.preventDefault();
  }

  const tip = hover !== null ? { item: items[hover], value: values[hover], before: before[hover] } : null;
  const tipWidth = 176;
  const tipHeight = tip && tip.before !== null ? 74 : 54;
  const tipX = tip ? Math.min(W - tipWidth, Math.max(0, xOf(hover) - tipWidth / 2)) : 0;
  const tipY = tip ? Math.max(0, yOf(Math.max(values[hover], before[hover] ?? 0)) - tipHeight - 18) : 0;

  return (
    <div className="prog-chart-box">
      <svg
        className="prog-chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        tabIndex={0}
        aria-label={`Use as setas para percorrer. ${items.map((item, i) => `${dayName(item.label)}: ${isFuture(i) ? "ainda não chegou" : describe(metric, values[i])}`).join("; ")}`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKeyDown}
        onBlur={() => setHover(null)}
      >
        <defs>
          <linearGradient id="prog-bar-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--prog-accent)" stopOpacity="0.62" />
            <stop offset="1" stopColor="var(--prog-accent)" stopOpacity="0.32" />
          </linearGradient>
        </defs>

        <line x1="0" x2={W} y1={BASE + 0.5} y2={BASE + 0.5} className="prog-baseline" />

        {hover !== null && <rect x={xOf(hover) - slot / 2 + 2} y={TOP - 30} width={slot - 4} height={BASE - TOP + 30} rx="10" className="prog-column" />}

        {items.map((item, i) => {
          if (isFuture(i)) return null;
          const value = values[i];
          const height = value > 0 ? Math.max(3, BASE - yOf(value)) : 0;
          return (
            <g key={`${metric}-${i}`}>
              {height > 0 && (
                <rect
                  x={xOf(i) - barWidth / 2}
                  y={BASE - height}
                  width={barWidth}
                  height={height}
                  rx={Math.min(5, barWidth / 3)}
                  fill={i === focus ? undefined : "url(#prog-bar-fill)"}
                  className={`prog-bar${i === focus ? " is-on" : ""}`}
                  style={{ "--i": i }}
                />
              )}
              {before[i] > 0 && (
                <line
                  x1={xOf(i) - barWidth / 2 - 5}
                  x2={xOf(i) + barWidth / 2 + 5}
                  y1={yOf(before[i])}
                  y2={yOf(before[i])}
                  className="prog-prev"
                  style={{ "--i": i }}
                />
              )}
            </g>
          );
        })}

        {goalLine > 0 && (
          <g className="prog-goal">
            <line x1="0" x2={W} y1={yOf(goalLine)} y2={yOf(goalLine)} />
            <text x={W} y={yOf(goalLine) - 8} textAnchor="end">meta {durationText(goalLine)}</text>
          </g>
        )}

        {focus >= 0 && values[focus] > 0 && hover === null && (
          <g className="prog-peak" transform={`translate(${xOf(focus)}, ${yOf(values[focus]) - 12})`}>
            <text y="-18" textAnchor="middle" className="prog-peak__kicker">pico</text>
            <text textAnchor="middle" className="prog-peak__value">{formatMetric(metric, values[focus])}</text>
          </g>
        )}

        {items.map((item, i) => {
          const near = hover !== null && i !== hover && Math.abs(i - hover) * slot < W * 0.06;
          if (!(i === hover || ((i % labelEvery === 0 || i === count - 1) && !near))) return null;
          return (
            <text key={i} x={xOf(i)} y={LABEL_Y} textAnchor="middle" className={`prog-axis${isFuture(i) ? " is-future" : ""}${i === hover ? " is-on" : ""}`}>
              {item.label}
            </text>
          );
        })}

        {tip && (
          <g className="prog-tip" transform={`translate(${tipX}, ${tipY})`} pointerEvents="none">
            <rect width={tipWidth} height={tipHeight} rx="12" />
            <text x="16" y="22" className="prog-tip__label">{dayName(tip.item.label)}</text>
            <text x="16" y="43" className="prog-tip__value">{describe(metric, tip.value)}</text>
            {tip.before !== null && <text x="16" y="62" className="prog-tip__sub">antes: {describe(metric, tip.before)}</text>}
          </g>
        )}
      </svg>
    </div>
  );
}
