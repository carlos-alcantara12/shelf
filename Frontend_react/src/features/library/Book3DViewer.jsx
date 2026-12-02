import { useEffect, useRef, useState } from "react";
import { coverColor, inkFor } from "@/lib/coverColor";
import { hdCover, statusLabel } from "@/lib/books";
import "./book3d.css";

const START = { rx: -8, ry: 90 }; // começa de lombada, como estava na estante
const REST = { rx: -10, ry: 28 }; // pose de exibição: capa em três quartos, com a lombada à vista
const FRICTION = 0.93;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
/** Espessura proporcional ao número de páginas, dentro de limites que mantêm a proporção crível. */
const thicknessFor = (pages) => clamp(Math.round((Number(pages) || 280) / 9), 22, 64);

/**
 * Livro em 3D (CSS puro, `preserve-3d`): capa, contracapa, lombada e o bloco de páginas.
 * Arraste para girar (com inércia), use as setas do teclado, ou dê dois cliques para virar.
 */
function Book3D({ entry, color }) {
  const bookRef = useRef(null);
  const state = useRef({ ...START, vx: 0, vy: 0, dragging: false, last: null, frame: 0, settled: false });
  const [coverFailed, setCoverFailed] = useState(false);
  const depth = thicknessFor(entry.book.total_pages);
  const ink = inkFor(color);

  useEffect(() => {
    const s = state.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const apply = () => {
      if (bookRef.current) bookRef.current.style.transform = `rotateX(${s.rx}deg) rotateY(${s.ry}deg)`;
    };
    if (reduced) {
      Object.assign(s, REST, { settled: true });
      apply();
      return undefined;
    }
    const start = performance.now();
    const tick = (now) => {
      if (!s.settled) {
        // Entrada: o livro sai da estante girando da lombada até a capa (ease-out-back).
        const t = Math.min(1, (now - start) / 1100);
        const c = 1.4;
        const e = 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
        s.rx = START.rx + (REST.rx - START.rx) * e;
        s.ry = START.ry + (REST.ry - START.ry) * e;
        if (t >= 1) s.settled = true;
      } else if (!s.dragging) {
        s.ry += s.vx;
        s.rx = clamp(s.rx + s.vy, -40, 40);
        s.vx *= FRICTION;
        s.vy *= FRICTION;
        if (Math.abs(s.vx) < 0.01 && Math.abs(s.vy) < 0.01) {
          // Parado: flutua levemente, sinal de que o objeto é interativo.
          s.vx = 0;
          s.vy = 0;
        }
      }
      apply();
      const float = s.settled && !s.dragging ? Math.sin(now / 900) * 4 : 0;
      if (bookRef.current) bookRef.current.parentElement.style.transform = `translateY(${float}px)`;
      s.frame = window.requestAnimationFrame(tick);
    };
    s.frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(s.frame);
  }, []);

  const onPointerDown = (event) => {
    const s = state.current;
    s.dragging = true;
    s.settled = true;
    s.last = { x: event.clientX, y: event.clientY };
    s.vx = 0;
    s.vy = 0;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event) => {
    const s = state.current;
    if (!s.dragging) return;
    const dx = event.clientX - s.last.x;
    const dy = event.clientY - s.last.y;
    s.last = { x: event.clientX, y: event.clientY };
    s.vx = dx * 0.45;
    s.vy = -dy * 0.3;
    s.ry += s.vx;
    s.rx = clamp(s.rx + s.vy, -40, 40);
  };
  const onPointerUp = () => {
    state.current.dragging = false;
  };
  const flip = () => {
    const s = state.current;
    s.settled = true;
    s.vx = 0;
    s.vy = 0;
    const target = s.ry + 180;
    const from = s.ry;
    const begin = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - begin) / 650);
      s.ry = from + (target - from) * (1 - (1 - t) ** 3);
      if (t < 1) window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  };
  const onKeyDown = (event) => {
    const s = state.current;
    const keys = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] };
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      flip();
      return;
    }
    const delta = keys[event.key];
    if (!delta) return;
    event.preventDefault();
    s.settled = true;
    s.ry += delta[0];
    s.rx = clamp(s.rx + delta[1], -40, 40);
  };

  const { title, author, cover_url: cover } = entry.book;
  return (
    <div
      className="b3d-stage"
      role="img"
      tabIndex={0}
      aria-label={`${title} em 3D. Arraste ou use as setas para girar; Enter vira o livro.`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={flip}
      onKeyDown={onKeyDown}
    >
      <div className="b3d-float">
        <div ref={bookRef} className="b3d-book" style={{ "--depth": `${depth}px`, "--book-color": color, "--book-ink": ink }}>
          <div className="b3d-face b3d-front">
            {cover && !coverFailed ? (
              <img src={hdCover(cover)} alt="" draggable="false" onError={() => setCoverFailed(true)} />
            ) : (
              <div className="b3d-plain">
                <strong>{title}</strong>
                <span>{author}</span>
              </div>
            )}
            <i className="b3d-hinge" />
            <i className="b3d-sheen" />
          </div>
          <div className="b3d-face b3d-back">
            <span>{author}</span>
          </div>
          <div className="b3d-face b3d-spine">
            <span>{title}</span>
          </div>
          <div className="b3d-face b3d-pages b3d-pages--side" />
          <div className="b3d-face b3d-pages b3d-pages--top" />
          <div className="b3d-face b3d-pages b3d-pages--bottom" />
        </div>
        <div className="b3d-shadow" aria-hidden="true" />
      </div>
    </div>
  );
}

/** Diálogo do visualizador: o livro em 3D à esquerda e um resumo com acesso aos detalhes completos. */
export default function Book3DViewer({ entry, onClose, onOpenDetails }) {
  const dialogRef = useRef(null);
  const [color, setColor] = useState("#80563e");

  useEffect(() => {
    let active = true;
    coverColor(entry.book.cover_url).then((value) => {
      if (active && value) setColor(value);
    });
    return () => {
      active = false;
    };
  }, [entry.book.cover_url]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const total = Number(entry.book.total_pages) || 0;
  const read = Math.min(total, Number(entry.pages_read) || 0);
  const percent = total ? Math.round((read / total) * 100) : null;

  return (
    <dialog
      ref={dialogRef}
      className="b3d-dialog"
      aria-labelledby="b3d-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialogRef.current.close();
      }}
    >
      <div className="b3d-layout">
        <Book3D entry={entry} color={color} />
        <div className="b3d-info">
          <p className="b3d-eyebrow">{statusLabel(entry.status)}</p>
          <h2 id="b3d-title">{entry.book.title}</h2>
          <p className="b3d-author">{entry.book.author}</p>
          {percent !== null && (
            <div className="b3d-progress">
              <div className="b3d-progress__bar"><i style={{ width: `${percent}%`, background: color }} /></div>
              <small>{read} de {total} páginas · {percent}%</small>
            </div>
          )}
          <p className="b3d-tip">Arraste para girar · dois cliques para virar</p>
          <div className="b3d-actions">
            <button type="button" className="b3d-btn b3d-btn--primary" onClick={() => { dialogRef.current.close(); onOpenDetails(entry); }}>
              Ver detalhes
            </button>
            <button type="button" className="b3d-btn" onClick={() => dialogRef.current.close()}>Voltar à estante</button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
