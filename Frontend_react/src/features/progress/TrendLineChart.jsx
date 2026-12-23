import { useEffect, useState } from "react";
import { durationText, formatMetric } from "./format";

const TOP = 64; // espaço para o rótulo sobre o ponto mais alto

const NOUNS = { pages: ["página", "páginas"], books: ["livro", "livros"] };
const describe = (metric, value) => (metric === "minutes" ? durationText(value) : `${Number(value).toLocaleString("pt-BR")} ${NOUNS[metric][value === 1 ? 0 : 1]}`);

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

/** Escala "redonda": passo de 1, 2, 2,5 ou 5 × 10ⁿ, com até `ticks` divisões acima de zero. */
function niceScale(max, ticks) {
  if (max <= 0) return { top: ticks, step: 1 };
  const raw = max / ticks;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].find((item) => item * power >= raw) * power);
  return { top: Math.ceil(max / step) * step, step };
}

/**
 * Curva monotônica (Fritsch–Carlson): suave como a referência, mas nunca passa acima ou abaixo
 * dos pontos vizinhos, então não inventa leitura que não aconteceu entre um mês e outro.
 */
function monotonePath(points) {
  const n = points.length;
  if (n < 2) return [];
  const slopes = points.slice(0, -1).map((point, i) => (points[i + 1].y - point.y) / (points[i + 1].x - point.x));
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0];
    if (i === n - 1) return slopes[n - 2];
    return slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2;
  });
  slopes.forEach((slope, i) => {
    if (slope === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      return;
    }
    const a = tangents[i] / slope;
    const b = tangents[i + 1] / slope;
    const size = a * a + b * b;
    if (size > 9) {
      const scale = 3 / Math.sqrt(size);
      tangents[i] = scale * a * slope;
      tangents[i + 1] = scale * b * slope;
    }
  });
  // Devolve um trecho por intervalo: assim a parte "fechada" usa exatamente a mesma curva da linha inteira.
  return points.slice(0, -1).map((point, i) => {
    const step = (points[i + 1].x - point.x) / 3;
    return ` C${point.x + step},${point.y + tangents[i] * step} ${points[i + 1].x - step},${points[i + 1].y - tangents[i + 1] * step} ${points[i + 1].x},${points[i + 1].y}`;
  });
}

/**
 * Evolução mês a mês em linha: valor escrito sobre cada ponto, guia tracejada até o eixo,
 * grade com escala à esquerda e área em degradê sob a curva. O último mês ainda está em andamento:
 * o ponto fica vazado e o trecho até ele tracejado. Com `currentIndex` (dias da semana), o que vem
 * depois dele ainda não chegou: só o rótulo aparece, apagado.
 */
export default function TrendLineChart({ periods, metric, best = null, currentIndex = null }) {
  const narrow = useNarrow();
  const [hover, setHover] = useState(null);
  const W = narrow ? 440 : 1000;
  // Mais alto que largo no celular, para a linha não virar um traço achatado.
  const H = narrow ? 420 : 460;
  const BASE = H - 58;
  const LABEL_Y = H - 22;
  const LEFT = narrow ? 44 : 64;
  const RIGHT = narrow ? 20 : 32;
  const count = periods.length;
  if (count < 2) return null;

  const lastIndex = currentIndex ?? count - 1;
  const values = periods.slice(0, lastIndex + 1).map((item) => item[metric] || 0);
  const { top, step } = niceScale(Math.max(...values), 4);
  const ticks = Math.round(top / step);
  const xOf = (i) => LEFT + ((W - LEFT - RIGHT) * i) / (count - 1);
  const yOf = (value) => BASE - (value / top) * (BASE - TOP);
  const points = values.map((value, i) => ({ x: xOf(i), y: yOf(value) }));
  const segments = monotonePath(points);
  const start = `M${points[0].x},${points[0].y}`;
  const line = start + segments.join("");
  const closedLine = start + segments.slice(0, -1).join("");
  const area = `${line} L${xOf(lastIndex)},${BASE} L${xOf(0)},${BASE} Z`;
  const bestIndex = best === null ? -1 : periods.findIndex((item) => item.offset === best);
  // No celular, escrever 12 valores embola: ficam o recorde, o mês atual e o que estiver em foco.
  // Meses zerados ficam sem número (o ponto no chão já diz isso), salvo o atual e o que estiver em foco.
  const showValue = (i) => i === lastIndex || i === hover || (values[i] > 0 && (!narrow || i === bestIndex));

  function indexAt(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * W;
    const index = Math.round(((x - LEFT) / (W - LEFT - RIGHT)) * (count - 1));
    return Math.min(lastIndex, Math.max(0, index));
  }

  function onKeyDown(event) {
    if (event.key === "ArrowRight") setHover((value) => Math.min(lastIndex, (value ?? -1) + 1));
    else if (event.key === "ArrowLeft") setHover((value) => Math.max(0, (value ?? count) - 1));
    else if (event.key === "Escape") setHover(null);
    else return;
    event.preventDefault();
  }

  const tip = hover !== null ? periods[hover] : null;
  const tipWidth = 190;
  const tipX = tip ? Math.min(W - tipWidth - 4, Math.max(4, xOf(hover) - tipWidth / 2)) : 0;
  const tipY = tip ? Math.min(BASE - 70, Math.max(4, yOf(values[hover]) + 18)) : 0;

  return (
    <div className="trend-chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        tabIndex={0}
        aria-label={`Use as setas para percorrer. ${periods.map((item, i) => `${item.title}: ${i > lastIndex ? "ainda não chegou" : `${describe(metric, values[i])}${i === lastIndex ? " (em andamento)" : ""}`}`).join("; ")}`}
        onPointerMove={(event) => setHover(indexAt(event))}
        onPointerLeave={() => setHover(null)}
        onPointerDown={(event) => setHover(indexAt(event))}
        onKeyDown={onKeyDown}
        onBlur={() => setHover(null)}
      >
        <defs>
          <linearGradient id="trend-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="trend-area__top" />
            <stop offset="1" className="trend-area__bottom" />
          </linearGradient>
          <filter id="trend-glow" x="-10%" y="-30%" width="120%" height="160%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {Array.from({ length: ticks + 1 }, (_, i) => {
          const value = step * i;
          const y = yOf(value);
          return (
            <g key={i} className="trend-grid">
              <line x1={LEFT} x2={W - RIGHT} y1={y} y2={y} />
              <text x={LEFT - 12} y={y + 4} textAnchor="end">{formatMetric(metric, Math.round(value))}</text>
            </g>
          );
        })}

        {points.map((point, i) => (
          <line key={i} className={`trend-drop${i === hover ? " is-on" : ""}`} x1={point.x} x2={point.x} y1={point.y + 6} y2={BASE} />
        ))}

        <path d={area} className="trend-area" fill="url(#trend-area)" />
        {/* Linha dos meses fechados cheia; o trecho até o mês atual, tracejado por baixo dela. */}
        <path d={line} className="trend-line is-partial" />
        <path d={closedLine} className="trend-line" pathLength="1" filter="url(#trend-glow)" />

        {points.map((point, i) => (
          <g key={i} className={`trend-point${i === lastIndex ? " is-current" : ""}${i === bestIndex ? " is-best" : ""}${i === hover ? " is-on" : ""}`} style={{ "--i": i }}>
            <circle cx={point.x} cy={point.y} r={i === hover ? 6.5 : 4.5} />
            {showValue(i) && (
              <text x={point.x} y={point.y - 14} textAnchor="middle" className="trend-value">
                {formatMetric(metric, values[i])}
              </text>
            )}
            {i === bestIndex && showValue(i) && (
              <text x={point.x} y={point.y - 32} textAnchor="middle" className="trend-kicker">recorde</text>
            )}
          </g>
        ))}

        {periods.map((item, i) => {
          // No celular, 12 rótulos ("07/12") se atropelam: fica um sim, um não, contando a partir do atual.
          const crowded = narrow && !item.short && count > 6 && (lastIndex - i) % 2 === 1 && i !== hover;
          if (crowded) return null;
          return (
            <text key={item.offset} x={xOf(i)} y={LABEL_Y} textAnchor="middle" className={`trend-axis${i === hover ? " is-on" : ""}${i > lastIndex ? " is-future" : ""}`}>
              {narrow && item.short ? item.short : item.label}
            </text>
          );
        })}

        {tip && (
          <g className="trend-tip" transform={`translate(${tipX}, ${tipY})`} pointerEvents="none">
            <rect width={tipWidth} height="56" rx="10" />
            <text x="14" y="22" className="trend-tip__label">{tip.title}{hover === lastIndex ? " · até agora" : ""}</text>
            <text x="14" y="42" className="trend-tip__value">{describe(metric, values[hover])}</text>
          </g>
        )}
      </svg>
    </div>
  );
}
