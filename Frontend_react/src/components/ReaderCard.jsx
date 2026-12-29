import { useMemo, useRef } from "react";
import { RANK_STEPS } from "@/lib/readerCard";
import "./ReaderCard.css";

const STATS = [
  { key: "books", label: "livros", unit: "" },
  { key: "hours", label: "horas", unit: "" },
  { key: "pages", label: "páginas", unit: "" },
];
const NUMERALS = ["I", "II", "III", "IV"];

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Código de barras de carteirinha de biblioteca, desenhado a partir do nome (sempre o mesmo para a mesma pessoa). */
function barcode(seed) {
  const text = `${seed || "shelf"}·shelf`;
  const bars = [];
  for (let i = 0; i < 34; i += 1) {
    const code = text.charCodeAt(i % text.length) + i * 7;
    bars.push({ width: 1 + (code % 3), gap: 1 + ((code >> 2) % 2) });
  }
  return bars;
}

/**
 * Cartão de leitor: uma carteirinha de biblioteca com a patente da pessoa. O numeral da patente fica em destaque
 * no canto (como nas cartas de jogos de esporte), os números de leitura vêm grandes, a trilha mostra onde a pessoa
 * está entre Bronze e Diamante, as conquistas são selos carimbados e o pé tem o código de barras da carteirinha.
 * `card`: { id, name, books, hours, pages, xp, next, badges }; `title`: nome no cartão; `profile`: tipo de leitor;
 * `photo`: foto de perfil (no lugar da medalha, com o aro do metal da patente).
 */
export default function ReaderCard({ card, title, profile, photo = "", tag = "Exemplo", footer = "Shelf · Cartão de leitor" }) {
  const ref = useRef(null);
  const rankIndex = Math.max(0, RANK_STEPS.findIndex((step) => step.id === card.id));
  const name = title || `Leitor ${card.name}`;
  const bars = useMemo(() => barcode(name), [name]);

  function onMove(event) {
    const node = ref.current;
    if (!node || prefersReducedMotion()) return;
    const box = node.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    node.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
    node.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
    node.style.setProperty("--rx", `${((0.5 - y) * 10).toFixed(2)}deg`);
    node.style.setProperty("--ry", `${((x - 0.5) * 12).toFixed(2)}deg`);
  }

  function onLeave() {
    const node = ref.current;
    if (!node) return;
    ["--mx", "--my", "--rx", "--ry"].forEach((property) => node.style.removeProperty(property));
  }

  return (
    <div className="wr-stage" onPointerMove={onMove} onPointerLeave={onLeave}>
      <article className={`wr-card wr-card--${card.id}`} ref={ref} key={card.id} aria-label={`Cartão de leitor, patente ${card.name}`}>
        <span className="wr-card__print" aria-hidden="true" />
        <span className="wr-card__sheen" aria-hidden="true" />

        <header className="wr-card__top">
          <div className="wr-numeral">
            <b aria-hidden="true">{NUMERALS[rankIndex]}</b>
            <span>{card.name}</span>
          </div>
          <span className="wr-card__tag">{tag}</span>
        </header>

        <div className="wr-card__id">
          {photo ? (
            <span className="wr-photo" aria-hidden="true"><img src={photo} alt="" /></span>
          ) : (
            <span className="wr-medal" aria-hidden="true">
              <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 18c8-3 15-2 22 3v30c-7-5-14-6-22-3V18Zm44 0c-8-3-15-2-22 3v30c7-5 14-6 22-3V18Z" />
              </svg>
            </span>
          )}
          <div className="wr-card__name">
            <h3>{name}</h3>
            {profile && <p>Leitor {profile}</p>}
          </div>
        </div>

        <dl className="wr-stats">
          {STATS.map((stat) => (
            <div key={stat.key}>
              <dt>{stat.label}</dt>
              <dd>{card[stat.key].toLocaleString("pt-BR")}{stat.unit}</dd>
            </div>
          ))}
        </dl>

        <div className="wr-path" role="img" aria-label={card.next ? `${card.xp}% do caminho até ${card.next}` : "Patente máxima"}>
          <ol aria-hidden="true">
            {RANK_STEPS.map((step, index) => (
              <li key={step.id} className={`wr-path__step wr-path__step--${step.id}${index < rankIndex ? " is-done" : ""}${index === rankIndex ? " is-here" : ""}`}>
                {index > 0 && <i style={{ "--fill": index <= rankIndex ? "100%" : index === rankIndex + 1 ? `${card.xp}%` : "0%" }} />}
                <span>{step.name}</span>
              </li>
            ))}
          </ol>
          <p>{card.next ? <>Rumo {card.next === "Prata" ? "à" : "ao"} <strong>{card.next}</strong> · {card.xp}%</> : <strong>Patente máxima</strong>}</p>
        </div>

        <ul className="wr-badges" aria-label="Conquistas">
          {card.badges.map((badge) => (
            <li key={badge}>{badge}</li>
          ))}
        </ul>

        <footer className="wr-card__foot">
          <span>{footer}</span>
          <span className="wr-barcode" aria-hidden="true">
            {bars.map((bar, index) => (
              <i key={index} style={{ width: bar.width, marginRight: bar.gap }} />
            ))}
          </span>
        </footer>
      </article>
    </div>
  );
}
