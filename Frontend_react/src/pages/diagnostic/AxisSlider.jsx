import TopicIcon from "@/components/TopicIcon";

// Um ícone por eixo, para a lista ser lida de relance (como os 12 eixos do 12 Axes).
const AXIS_ICON = {
  S1: "gauge",
  S2: "heart",
  S3: "mask",
  S4: "puzzle",
  S5: "globe",
  S6: "ruler",
  H1: "book",
  H2: "calendar",
  H4: "repeat",
  H5: "target",
  H6: "compass",
  H7: "people",
};

/**
 * Posição da pessoa entre dois polos, no formato de resultado do 12 Axes: nome do eixo com a força da inclinação
 * num selo ("Forte · Desafiador"), e embaixo os dois polos com a porcentagem de cada um, o lado que vence em negrito
 * e na cor do eixo. A barra sai do centro na direção do polo dominante.
 */
export default function AxisSlider({ axis, index = 0 }) {
  const lean = axis.score >= 56 ? "high" : axis.score <= 44 ? "low" : "mid";
  const high = Math.round(axis.score);
  const low = 100 - high;
  const pole = lean === "high" ? axis.high : axis.low;
  const percent = lean === "high" ? high : low;
  // Intensidade calculada no servidor ("Forte", "Inclinado"…).
  const strength = lean === "mid" ? "Equilibrado" : `${axis.intensity && axis.intensity !== "Equilibrado" ? axis.intensity : "Inclinado"} · ${pole}`;

  return (
    <li className={`dg-axis is-${lean}`} style={{ "--axis": `var(--axis-${axis.code})`, "--i": index }}>
      <div className="dg-axis__head">
        <span className="dg-axis__icon" aria-hidden="true"><TopicIcon name={AXIS_ICON[axis.code] || "star"} /></span>
        <span className="dg-axis__name">{axis.label}</span>
        <span className="dg-axis__value">{strength}</span>
      </div>
      <div
        className="dg-axis__scale"
        role="img"
        aria-label={`${axis.label}: ${lean === "mid" ? "equilibrado" : `${percent}% ${pole}`}. ${axis.low} ${low}%, ${axis.high} ${high}%.`}
      >
        <span className={`dg-axis__pole${lean === "low" ? " is-active" : ""}`}>
          {axis.low} <b>{low}%</b>
        </span>
        <span className="dg-slider" aria-hidden="true">
          <i className="dg-slider__fill" style={{ left: `${Math.min(axis.score, 50)}%`, width: `${Math.max(1.5, Math.abs(axis.score - 50))}%` }} />
          <i className="dg-slider__tick" />
        </span>
        <span className={`dg-axis__pole dg-axis__pole--high${lean === "high" ? " is-active" : ""}`}>
          <b>{high}%</b> {axis.high}
        </span>
      </div>
    </li>
  );
}
