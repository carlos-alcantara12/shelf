import "./gauge.css";

const TICKS = 24;

/**
 * Mostrador de meta: 24 marcas em volta, como as horas de um relógio; acendem conforme o alvo avança.
 * Ao chegar a 100%, todas ficam na cor de "meta batida". `value` e `target` na mesma unidade.
 */
export default function GoalGauge({ label, value, target, format = String, caption }) {
  const ratio = target > 0 ? Math.min(1, value / target) : 0;
  const met = target > 0 && value >= target;
  const lit = Math.round(ratio * TICKS);
  return (
    <figure className={`gauge${met ? " is-met" : ""}`}>
      <svg viewBox="0 0 100 100" role="img" aria-label={`${label}: ${format(value)} de ${format(target)}`}>
        {Array.from({ length: TICKS }, (_, index) => (
          <line
            key={index}
            x1="50"
            y1="7"
            x2="50"
            y2={index % 6 === 0 ? 19 : 16}
            transform={`rotate(${(index * 360) / TICKS} 50 50)`}
            className={index < lit ? "is-on" : undefined}
            style={{ "--i": index }}
          />
        ))}
        <text x="50" y="50" dy="0.35em">{Math.round(ratio * 100)}%</text>
      </svg>
      <figcaption>
        <span className="gauge__label">{label}</span>
        <strong>{format(value)}</strong>
        <span className="gauge__target">de {format(target)}</span>
        {caption && <span className="gauge__caption">{caption}</span>}
      </figcaption>
    </figure>
  );
}
