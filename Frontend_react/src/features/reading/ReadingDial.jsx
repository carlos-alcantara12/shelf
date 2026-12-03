import { useRef, useState } from "react";
import { formatDuration } from "@/lib/books";
import "./reading-panel.css";

const RADIUS = 96;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const STEP = 5; // o relógio escolhe o tempo de 5 em 5 minutos
const MAX_MINUTES = 60; // uma volta completa = 1 hora
const MAX_TYPED = 240; // digitando, dá para pedir até 4 horas

export const PlayIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" /></svg>
);
export const StopIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" /></svg>
);

/** Minutos (0–60, de 5 em 5) do ponto do relógio sob o ponteiro, a partir do 12 no sentido horário. */
function minutesAtPoint(svg, clientX, clientY) {
  const box = svg.getBoundingClientRect();
  const dx = clientX - (box.left + box.width / 2);
  const dy = clientY - (box.top + box.height / 2);
  const angle = (Math.atan2(dx, -dy) * 180) / Math.PI; // 0 no topo, cresce no sentido horário
  const minutes = Math.round((((angle + 360) % 360) / 360) * MAX_MINUTES / STEP) * STEP;
  return minutes;
}

/**
 * Relógio da sessão, no estilo dos timers visuais (Time Timer, ZenTimer): parado, a pessoa arrasta no
 * anel para escolher quanto quer ler (cada volta completa é 1 hora); depois de iniciar, o relógio conta de
 * trás para frente e a fatia colorida diminui até zerar. Sem tempo escolhido, a leitura é livre e o relógio
 * conta para a frente. Desenho em SVG com stroke-dashoffset.
 */
export default function ReadingDial({ running, elsewhere, elapsed, targetMinutes, todaySeconds, goal, selectable, onSelect, action }) {
  const svgRef = useRef(null);
  const dragRef = useRef(null); // { last } enquanto a pessoa arrasta no relógio
  const [typing, setTyping] = useState(null); // texto do campo enquanto a pessoa digita os minutos
  const target = targetMinutes ? targetMinutes * 60 : null;
  const remaining = target ? Math.max(0, target - elapsed) : 0;
  const done = running && target && elapsed >= target;

  // Fatia colorida, sempre na escala de 1 hora: parada mostra o tempo escolhido; lendo, o que falta.
  let fraction = 0;
  if (running) fraction = target ? Math.min(1, remaining / 3600) : (elapsed % 3600) / 3600;
  else if (target) fraction = Math.min(1, target / 3600);

  let clock = formatDuration(0);
  if (running) clock = target ? formatDuration(remaining) : formatDuration(elapsed);
  else if (target) clock = formatDuration(target);

  let kicker = "pronto para ler";
  let detail = selectable ? "Arraste o anel ou toque nos números" : "";
  if (elsewhere) {
    kicker = "outra leitura em andamento";
    detail = "";
  } else if (running) {
    kicker = done ? "tempo concluído" : target ? "faltam" : "lendo agora";
    if (!target) detail = "Leitura livre";
    else if (done) detail = `${targetMinutes} min de leitura · continue se quiser`;
    else detail = `de ${targetMinutes} min`;
  } else if (target) {
    detail = `Sessão de ${targetMinutes} min`;
  }

  // Arrastar no relógio: acompanha o ponteiro e não "salta" de 60 para 0 ao passar pelo topo.
  const pick = (event) => {
    let value = minutesAtPoint(svgRef.current, event.clientX, event.clientY);
    const last = dragRef.current?.last;
    if (last !== undefined && last !== null) {
      if (last >= 45 && value <= 15) value = MAX_MINUTES;
      else if (last <= 15 && value >= 45 && last !== MAX_MINUTES) value = 0;
    }
    if (dragRef.current) dragRef.current.last = value;
    onSelect(value);
  };
  const onPointerDown = (event) => {
    if (!selectable || event.button !== 0) return;
    dragRef.current = { last: null };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Sem captura, a escolha ainda funciona enquanto o ponteiro estiver no relógio.
    }
    pick(event);
  };
  const onPointerMove = (event) => {
    if (dragRef.current) pick(event);
  };
  const onPointerUp = () => {
    dragRef.current = null;
  };
  const commitTyping = () => {
    const value = Number.parseInt(typing, 10);
    if (Number.isFinite(value)) onSelect(Math.min(MAX_TYPED, Math.max(0, value)));
    setTyping(null);
  };
  const onKeyDown = (event) => {
    if (typing !== null) return;
    const value = targetMinutes || 0;
    const keys = { ArrowUp: STEP, ArrowRight: STEP, ArrowDown: -STEP, ArrowLeft: -STEP, PageUp: 15, PageDown: -15 };
    if (event.key === "Home") onSelect(0);
    else if (event.key === "End") onSelect(MAX_MINUTES);
    else if (keys[event.key]) onSelect(Math.min(MAX_MINUTES, Math.max(0, value + keys[event.key])));
    else return;
    event.preventDefault();
  };

  const knobAngle = (fraction * 360) % 360 === 0 && fraction > 0 ? 360 : fraction * 360;
  const todayMinutes = Math.floor(todaySeconds / 60);
  const todayPercent = goal ? Math.min(100, Math.round((todaySeconds / (goal * 60)) * 100)) : 0;
  const state = elsewhere ? "is-blocked" : done ? "is-done" : running ? "is-running" : target ? "is-planned" : "";

  return (
    <div className={["rp-dial", state, selectable && "is-selectable"].filter(Boolean).join(" ")}>
      <div
        className="rp-dial__face"
        role={selectable ? "slider" : undefined}
        tabIndex={selectable ? 0 : undefined}
        aria-label={selectable ? "Tempo de leitura da sessão" : undefined}
        aria-valuemin={selectable ? 0 : undefined}
        aria-valuemax={selectable ? MAX_MINUTES : undefined}
        aria-valuenow={selectable ? targetMinutes || 0 : undefined}
        aria-valuetext={selectable ? (targetMinutes ? `${targetMinutes} minutos` : "Leitura livre, sem tempo") : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={selectable ? onKeyDown : undefined}
      >
        <svg ref={svgRef} className="rp-dial__svg" viewBox="0 0 240 240" aria-hidden="true">
          <circle className="rp-dial__glow" cx="120" cy="120" r={RADIUS} />
          <circle className="rp-dial__track" cx="120" cy="120" r={RADIUS} />
          <circle
            className="rp-dial__arc"
            cx="120"
            cy="120"
            r={RADIUS}
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - fraction)}
            transform="rotate(-90 120 120)"
          />
          {/* Alça na ponta da fatia: indica que dá para arrastar. */}
          {selectable && (
            <g className="rp-dial__knob" style={{ transform: `rotate(${knobAngle}deg)` }}>
              <circle cx="120" cy={120 - RADIUS} r="11" />
            </g>
          )}
          {running && (
            <g className="rp-dial__hand" style={{ transform: `rotate(${(elapsed % 60) * 6}deg)` }}>
              <circle cx="120" cy={120 - RADIUS} r="6" />
            </g>
          )}
        </svg>
        <div className="rp-dial__center">
          <p className="rp-kicker">{kicker}</p>
          {typing !== null ? (
            <label className="rp-clock rp-clock--input" onPointerDown={(event) => event.stopPropagation()}>
              <input
                autoFocus
                inputMode="numeric"
                aria-label="Minutos de leitura"
                value={typing}
                maxLength={3}
                onChange={(event) => setTyping(event.target.value.replace(/D/g, ""))}
                onBlur={commitTyping}
                onKeyDown={(event) => {
                  if (event.key === "Enter") commitTyping();
                  else if (event.key === "Escape") {
                    event.stopPropagation();
                    setTyping(null);
                  }
                }}
              />
              <span>min</span>
            </label>
          ) : selectable ? (
            <button
              type="button"
              className="rp-clock rp-clock--edit"
              aria-label="Digitar os minutos de leitura"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => setTyping(targetMinutes ? String(targetMinutes) : "")}
            >
              {clock}
            </button>
          ) : (
            <div className="rp-clock" role="timer" aria-live="off">{clock}</div>
          )}
          {detail && <p className="rp-dial__detail">{detail}</p>}
        </div>
      </div>
      {action}
      {goal > 0 && (
        <div className="rp-today" role="progressbar" aria-label="Meta diária de leitura" aria-valuemin={0} aria-valuemax={100} aria-valuenow={todayPercent}>
          <span>Hoje</span>
          <div className="rp-today__bar"><i style={{ width: `${todayPercent}%` }} /></div>
          <span><strong>{todayMinutes}</strong> de {goal} min</span>
        </div>
      )}
    </div>
  );
}
