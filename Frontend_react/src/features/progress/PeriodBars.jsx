import { useState } from "react";
import { formatMetric } from "./format";

const W = 720;
const H = 240;
const PAD = { top: 28, right: 8, bottom: 28, left: 44 };

/** Teto "redondo" do eixo: 30 min, 1 h, 2 h…; ou 10, 20, 50 páginas… */
function niceMax(value, metric) {
  if (metric === "minutes") {
    const steps = [15, 30, 60, 90, 120, 180, 240, 360, 480, 720, 960, 1440, 2400, 3600, 6000, 9000, 12000, 18000];
    return steps.find((step) => step >= value) || Math.ceil(value / 6000) * 6000;
  }
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, value)));
  return [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((step) => step >= value) || 10 * magnitude;
}

const axisText = (metric, value) => (metric === "minutes" ? (value >= 60 ? `${Math.round((value / 60) * 10) / 10}h` : `${value}m`) : String(value));

/**
 * Barras do período: uma por dia (semana e mês) ou por mês (ano). Linha pontilhada da meta diária quando
 * a métrica é a da meta; os dias que ainda não chegaram ficam apagados. Passar o mouse mostra o valor.
 */
export default function PeriodBars({ buckets, metric, labels, titles, futureFrom = null, goalLine = null, highlight = null }) {
  const [hover, setHover] = useState(null);
  const values = buckets.map((item) => item[metric] || 0);
  const top = niceMax(Math.max(goalLine || 0, ...values, 1), metric);
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const slot = innerW / buckets.length;
  const barW = Math.max(4, Math.min(44, slot * 0.62));
  const y = (value) => PAD.top + innerH - (value / top) * innerH;
  const showEvery = buckets.length > 12 ? Math.ceil(buckets.length / 8) : 1;
  const best = values.indexOf(Math.max(...values));
  const ticks = [0, top / 2, top];

  return (
    <svg className="pb" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Gráfico de ${metric === "minutes" ? "tempo" : "páginas"} no período`} onMouseLeave={() => setHover(null)}>
      {ticks.map((tick) => (
        <g key={tick} className="pb-grid">
          <line x1={PAD.left} x2={W - PAD.right} y1={y(tick)} y2={y(tick)} />
          <text x={PAD.left - 10} y={y(tick) + 4} textAnchor="end">{axisText(metric, Math.round(tick))}</text>
        </g>
      ))}
      {goalLine ? (
        <g className="pb-goal">
          <line x1={PAD.left} x2={W - PAD.right} y1={y(goalLine)} y2={y(goalLine)} />
          <text x={W - PAD.right} y={y(goalLine) - 6} textAnchor="end">meta</text>
        </g>
      ) : null}
      {values.map((value, index) => {
        const x = PAD.left + slot * index + (slot - barW) / 2;
        const future = futureFrom !== null && index >= futureFrom;
        const inRange = highlight ? index >= highlight[0] && index <= highlight[1] : true;
        const met = goalLine && value >= goalLine;
        const h = Math.max(value > 0 ? 3 : 0, (value / top) * innerH);
        return (
          <g
            key={index}
            className={`pb-col${future ? " is-future" : ""}${hover === index ? " is-hover" : ""}${inRange ? "" : " is-out"}`}
            onMouseEnter={() => setHover(index)}
          >
            <rect className="pb-hit" x={PAD.left + slot * index} y={PAD.top} width={slot} height={innerH} />
            <rect className={`pb-bar${met ? " is-met" : ""}${index === best && value > 0 ? " is-best" : ""}`} x={x} y={PAD.top + innerH - h} width={barW} height={h} rx={Math.min(6, barW / 2)} style={{ "--i": index }}>
              <title>{`${titles[index]}: ${formatMetric(metric, value)}`}</title>
            </rect>
            {(index % showEvery === 0 || hover === index) && (
              <text className="pb-axis" x={x + barW / 2} y={H - 8} textAnchor="middle">{labels[index]}</text>
            )}
            {hover === index && !future && (
              <text className="pb-value" x={x + barW / 2} y={PAD.top + innerH - h - 8} textAnchor="middle">{formatMetric(metric, value)}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
