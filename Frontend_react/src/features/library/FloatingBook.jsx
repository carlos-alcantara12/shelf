import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { inkFor } from "@/lib/coverColor";
import { useCoverSpine } from "@/lib/coverSpine";
import { hdCover, spineWidth } from "@/lib/books";
import { useReadingSession } from "@/app/ReadingSessionContext";
import { useLibrary } from "@/app/LibraryContext";
import QuickReading from "@/features/reading/QuickReading";
import ReadingHistory from "@/features/reading/ReadingHistory";
import useEntryActions from "@/features/reading/useEntryActions";
import "./book3d.css";

const IN_MS = 950; // tempo para sair da estante e chegar à frente
const OUT_MS = 720; // tempo para voltar ao lugar
const REST = { rx: -10, ry: 28 }; // pose de exibição: capa em três quartos, com a lombada à vista
const SPINE_RY = 90; // nesta rotação o livro mostra só a lombada, como na estante
const FRICTION = 0.93;
const SPINE_REFERENCE_HEIGHT = 212; // altura média (px) das lombadas na estante
const PANEL_GAP = 96; // espaço entre o livro e o relógio
const DOCK_SPACE = 124; // barra de ações no rodapé (Voltar / Começar sessão) e a linha acima dela
const TITLE_SPACE = 72; // título e autor sob o livro
const WIDE = 900; // a partir desta largura o relógio fica ao lado; abaixo, sob o livro

/**
 * Onde o livro e o relógio ficam no modo leitura (tela de sessão, no modelo do Ziggur): o livro com o título embaixo
 * à esquerda, o relógio à direita, e a barra de ações ocupando o rodapé. O grupo fica centrado no espaço acima da
 * barra; em telas estreitas, livro, título e relógio empilham.
 */
function readingLayout(size) {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const centerY = height * TARGET_Y;
  const area = height - DOCK_SPACE;
  if (width >= WIDE) {
    const scale = clamp((area - TITLE_SPACE - 96) / size.height, 0.6, 0.98);
    const bookWidth = size.width * scale;
    const bookHeight = size.height * scale;
    const dial = Math.round(clamp(Math.min(width * 0.34, area - 40), 280, 440));
    const group = bookWidth + PANEL_GAP + dial;
    const middle = area / 2 + 8;
    const bookCenter = middle - TITLE_SPACE / 2;
    return {
      book: { x: -group / 2 + bookWidth / 2, y: bookCenter - centerY, s: scale },
      title: { left: width / 2 - group / 2 + bookWidth / 2, top: bookCenter + bookHeight / 2 + 22, width: Math.max(bookWidth + 80, 240) },
      panel: { left: width / 2 - group / 2 + bookWidth + PANEL_GAP, top: middle, wide: true, dial },
    };
  }
  const dial = Math.round(clamp(Math.min(width - 48, 360), 240, 360));
  const scale = clamp((area * 0.24) / size.height, 0.28, 0.6);
  const bookHeight = size.height * scale;
  const top = Math.max(64, area * 0.06);
  return {
    book: { x: 0, y: top + bookHeight / 2 - centerY, s: scale },
    title: { left: width / 2, top: top + bookHeight + 12, width: Math.min(width - 48, 320) },
    // Em pé, o painel vai até a barra de ações; se ainda faltar altura, ele rola (o tempo fica no topo).
    panel: { left: width / 2, top: top + bookHeight + 12 + 58, wide: false, dial, maxHeight: area - (top + bookHeight + 12 + 58) - 8 },
  };
}
const TARGET_Y = 0.4; // altura (fração da tela) onde o livro fica depois de sair da estante
const COMPACT_Y = 0.36; // no catálogo, um pouco mais alto: abaixo dele vem o formulário de pôr na estante

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutBack = (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;

/** Tamanho do livro na frente da estante: cabe na tela e mantém a proporção 2:3. */
/** Altura do livro aberto; `compact` (catálogo) deixa espaço para a situação, a página e o total da edição. */
function bookSize(compact = false) {
  const height = Math.round(clamp(window.innerHeight * (compact ? 0.4 : 0.46), 220, 380));
  return { width: Math.round(height * (2 / 3)), height };
}

/**
 * O livro sai da própria lombada (técnica FLIP: mede a lombada, posiciona o modelo 3D por cima
 * dela e anima só `transform` até a frente da estante), fica livre para girar e volta ao lugar.
 * Não é um diálogo: não há painel, só o livro e uma legenda; clicar fora ou Esc devolve o livro.
 */
// Ritmo médio de leitura usado só para estimar o tamanho de um livro ainda não começado.
const PAGES_PER_HOUR = 40;

/** "cerca de 7 h", "cerca de 1 h 30", "menos de 1 h". */
function readingEstimate(pages) {
  const minutes = Math.round(((pages / PAGES_PER_HOUR) * 60) / 30) * 30;
  if (minutes < 60) return "menos de 1 h";
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `cerca de ${hours} h 30` : `cerca de ${hours} h`;
}

/**
 * `from="spine"` (estante): sai da lombada. `from="cover"` (busca): sai da capa, já de frente.
 * `actions(close)` troca os botões de leitura por outros (na busca: pôr na estante) e desliga o modo leitura.
 */
export default function FloatingBook({ entry: opened, color, getSpineRect, onReturned, from = "spine", actions = null }) {
  // Na estante, o livro segue a biblioteca (página e situação mudam enquanto está aberto); no catálogo, é a obra buscada.
  const { entries } = useLibrary();
  const entry = (!actions && entries.find((item) => item.id === opened.id)) || opened;
  const startRy = from === "cover" ? 0 : SPINE_RY;
  const anchorRef = useRef(null);
  const bookRef = useRef(null);
  const afterReturnRef = useRef(null);
  const [size] = useState(() => bookSize(Boolean(actions)));
  const centerY = actions ? COMPACT_Y : TARGET_Y;
  const [phase, setPhase] = useState("in"); // in | idle | out
  const [coverFailed, setCoverFailed] = useState(false);
  // A lombada do livro 3D é a mesma da estante: a borda da capa que dá a volta no livro.
  const coverSpine = useCoverSpine(entry.book.cover_url);
  const { session } = useReadingSession();
  const { setStatus, reread } = useEntryActions();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  async function act(run) {
    setBusy(true);
    setActionError("");
    try {
      await run();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusy(false);
    }
  }
  // Modo leitura: o livro dá lugar ao relógio. Já começa nele se este livro está sendo lido agora.
  const [reading, setReading] = useState(() => !actions && session?.book === entry.book.id);
  const [layout, setLayout] = useState(() => readingLayout(bookSize()));
  const s = useRef({ rx: 0, ry: startRy, vx: 0, vy: 0, dragging: false, last: null, mode: "in", t0: 0, from: null, to: null, off: { x: 0, y: 0, s: 1 }, offTarget: { x: 0, y: 0, s: 1 } });

  // Mesma escala da estante: a grossura da lombada (pelas páginas) sobre a altura média de uma lombada.
  const depth = Math.round(clamp((spineWidth(entry.book.total_pages) / SPINE_REFERENCE_HEIGHT) * size.height, 14, size.width * 0.6));
  const target = { x: window.innerWidth / 2, y: window.innerHeight * centerY };

  /** Deslocamento e escala que põem o livro exatamente sobre a lombada (o "Invert" do FLIP). */
  const flightFromSpine = useCallback(() => {
    const rect = getSpineRect();
    if (!rect) return { dx: 0, dy: window.innerHeight, scale: 0.4 };
    return {
      dx: rect.left + rect.width / 2 - window.innerWidth / 2,
      dy: rect.top + rect.height / 2 - window.innerHeight * centerY,
      scale: rect.height / size.height,
    };
  }, [getSpineRect, size.height, centerY]);

  const startReturn = useCallback(
    (after) => {
      const state = s.current;
      if (state.mode === "out") return;
      afterReturnRef.current = after || null;
      state.dragging = false;
      state.vx = 0;
      state.vy = 0;
      state.mode = "out";
      state.t0 = performance.now();
      // Volta pela menor rotação até mostrar a lombada de novo.
      state.from = { rx: state.rx, ry: state.ry };
      state.to = { rx: 0, ry: startRy + 360 * Math.round((state.ry - startRy) / 360), ...flightFromSpine() };
      setPhase("out");
    },
    [flightFromSpine, startRy],
  );

  // Laço de animação único: voo de ida, inércia do giro, flutuação e voo de volta.
  useEffect(() => {
    const state = s.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = flightFromSpine();
    state.from = start;
    state.t0 = performance.now();
    let frame = 0;

    const render = (dx, dy, scale, lift) => {
      if (anchorRef.current) anchorRef.current.style.transform = `translate(${dx}px, ${dy + lift}px) scale(${scale})`;
      if (bookRef.current) bookRef.current.style.transform = `rotateX(${state.rx}deg) rotateY(${state.ry}deg)`;
    };

    const tick = (now) => {
      if (state.mode === "in") {
        const t = reduced ? 1 : Math.min(1, (now - state.t0) / IN_MS);
        const move = easeInOut(t);
        // Primeiro o livro desliza para fora da prateleira; o giro começa logo depois.
        const turn = easeOutBack(clamp((t - 0.18) / 0.82, 0, 1));
        state.rx = lerp(0, REST.rx, turn);
        state.ry = lerp(startRy, REST.ry, turn);
        const arc = -Math.sin(Math.PI * move) * 40; // leve arco para cima, como quem puxa o livro
        render(start.dx * (1 - move), start.dy * (1 - move), lerp(start.scale, 1, move), arc);
        if (t >= 1) {
          state.mode = "idle";
          state.idleFrom = now;
          setPhase("idle");
        }
      } else if (state.mode === "idle") {
        if (!state.dragging) {
          state.ry += state.vx;
          state.rx = clamp(state.rx + state.vy, -40, 40);
          state.vx *= FRICTION;
          state.vy *= FRICTION;
          if (Math.abs(state.vx) < 0.01) state.vx = 0;
          if (Math.abs(state.vy) < 0.01) state.vy = 0;
        }
        const bob = reduced || state.dragging ? 0 : Math.sin((now - state.idleFrom) / 900) * 5;
        // Desliza suavemente até a posição do modo leitura (ou de volta ao centro).
        const { off, offTarget } = state;
        const k = reduced ? 1 : 0.12;
        off.x += (offTarget.x - off.x) * k;
        off.y += (offTarget.y - off.y) * k;
        off.s += (offTarget.s - off.s) * k;
        render(off.x, off.y, off.s, bob);
      } else {
        const t = reduced ? 1 : Math.min(1, (now - state.t0) / OUT_MS);
        const move = easeInOut(t);
        const { from, to } = state;
        state.rx = lerp(from.rx, to.rx, move);
        state.ry = lerp(from.ry, to.ry, move);
        const { off } = state;
        render(lerp(off.x, to.dx, move), lerp(off.y, to.dy, move), lerp(off.s, to.scale, move), -Math.sin(Math.PI * move) * 30);
        if (t >= 1) {
          window.cancelAnimationFrame(frame);
          onReturned(afterReturnRef.current);
          return;
        }
      }
      frame = window.requestAnimationFrame(tick);
    };
    render(start.dx, start.dy, start.scale, 0); // primeiro quadro exatamente sobre a lombada
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
    // O laço roda uma vez por livro aberto; o retorno lê o estado pelo ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Modo leitura: diz ao laço de animação para onde levar o livro; recalcula se a janela mudar de tamanho.
  useEffect(() => {
    s.current.offTarget = reading ? layout.book : { x: 0, y: 0, s: 1 };
  }, [reading, layout]);
  useEffect(() => {
    const onResize = () => setLayout(readingLayout(size));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [size]);

  // Foco no livro quando ele chega; Esc devolve à estante.
  useEffect(() => {
    if (phase === "idle") anchorRef.current?.focus({ preventScroll: true, focusVisible: false });
  }, [phase]);
  useEffect(() => {
    const onKey = (event) => {
      // Com um modal aberto (dicionário, tradução), o Esc fecha só o modal.
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) startReturn();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [startReturn]);

  const flip = () => {
    const state = s.current;
    if (state.mode !== "idle") return;
    state.vx = 0;
    state.vy = 0;
    const from = state.ry;
    const begin = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - begin) / 650);
      state.ry = from + 180 * (1 - (1 - t) ** 3);
      if (t < 1 && state.mode === "idle") window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  };

  const onPointerDown = (event) => {
    const state = s.current;
    if (state.mode !== "idle" || event.button !== 0) return;
    state.dragging = true;
    state.moved = false;
    state.last = { x: event.clientX, y: event.clientY };
    state.vx = 0;
    state.vy = 0;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Sem captura o giro ainda funciona enquanto o ponteiro estiver sobre o livro.
    }
  };
  const onPointerMove = (event) => {
    const state = s.current;
    if (!state.dragging) return;
    const dx = event.clientX - state.last.x;
    const dy = event.clientY - state.last.y;
    state.last = { x: event.clientX, y: event.clientY };
    state.vx = dx * 0.45;
    state.vy = -dy * 0.3;
    state.ry += state.vx;
    state.rx = clamp(state.rx + state.vy, -40, 40);
  };
  const onPointerUp = () => {
    s.current.dragging = false;
  };
  const onKeyDown = (event) => {
    const state = s.current;
    if (state.mode !== "idle") return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      flip();
      return;
    }
    const delta = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[event.key];
    if (!delta) return;
    event.preventDefault();
    state.ry += delta[0];
    state.rx = clamp(state.rx + delta[1], -40, 40);
  };

  const { title, author, cover_url: cover } = entry.book;
  const total = Number(entry.book.total_pages) || 0;
  const read = Math.min(total, Number(entry.pages_read) || 0);
  const percent = total ? Math.round((read / total) * 100) : null;
  const notStarted = entry.status !== "READ" && !(Number(entry.pages_read) > 0);
  const ink = inkFor(color);

  return createPortal(
    <div className={`fb-layer is-${phase}${reading ? " is-reading" : ""}${from === "cover" ? " fb-layer--search" : ""}`} style={{ "--book-color": color }}>
      <div className="fb-veil" aria-hidden="true" onClick={() => startReturn()} />
      <div
        ref={anchorRef}
        className="fb-anchor"
        role="img"
        tabIndex={-1}
        aria-label={`${title}, em 3D. Arraste ou use as setas para girar; Enter vira o livro; ${from === "cover" ? "Esc fecha." : "Esc devolve à estante."}`}
        style={{ left: target.x, top: target.y, "--w": `${size.width}px`, "--h": `${size.height}px` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={flip}
        onKeyDown={onKeyDown}
      >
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
          <div
            className={`b3d-face b3d-spine${coverSpine ? " has-art" : ""}`}
            style={coverSpine ? { "--spine-color": coverSpine.color, "--spine-ink": coverSpine.ink, "--spine-texture": `url("${coverSpine.texture}")` } : undefined}
          >
            <span>{title}</span>
          </div>
          <div className="b3d-face b3d-pages b3d-pages--side" />
          <div className="b3d-face b3d-pages b3d-pages--top" />
          <div className="b3d-face b3d-pages b3d-pages--bottom" />
          {/* Marcador de página: sai do topo do miolo na altura do progresso (capa = início, contracapa = fim). */}
          {percent > 0 && percent < 100 && (
            <i className="b3d-mark" aria-hidden="true" style={{ "--mark-z": `${depth / 2 - 3 - ((depth - 6) * percent) / 100}px` }} />
          )}
        </div>
      </div>

      <div className={`fb-caption${reading ? " is-hidden" : ""}`} style={{ top: target.y + size.height / 2 + 28 }} aria-hidden={reading || undefined}>
        <h2>{title}</h2>
        <p className="fb-author">{author}</p>
        {notStarted ? (
          // Livro ainda não começado: em vez da barra vazia, o tamanho da leitura que vem pela frente.
          total > 0 && (
            <dl className="fb-facts">
              <div><dt>Páginas</dt><dd>{total.toLocaleString("pt-BR")}</dd></div>
              <div><dt>Leitura estimada</dt><dd title={`Estimativa a ${PAGES_PER_HOUR} páginas por hora`}>{readingEstimate(total)}</dd></div>
            </dl>
          )
        ) : percent !== null && (
          <div className="fb-progress" aria-label={`${read} de ${total} páginas lidas`}>
            <i style={{ width: `${percent}%` }} />
          </div>
        )}
        {total === 0 && actions && <p className="fb-author">Número de páginas não informado.</p>}
        <div className="fb-actions">
          {actions ? actions(startReturn) : (
            <>
              <button type="button" className="fb-btn fb-btn--primary fb-btn--read" tabIndex={reading ? -1 : undefined} onClick={() => setReading(true)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" /></svg>
                {notStarted ? "Começar a ler" : "Iniciar leitura"}
              </button>
              {entry.status !== "READ" && entry.status !== "ABANDONED" && (
                <button type="button" className="fb-btn" tabIndex={reading ? -1 : undefined} onClick={() => setReading("log")}>
                  {notStarted ? "Já comecei" : "Registrar páginas"}
                </button>
              )}
            </>
          )}
        </div>
        {!actions && (
          // Situações e histórico: ações de menor peso, em texto, abaixo dos botões principais.
          <div className="fb-more">
            {entry.status === "READING" && (
              <button type="button" disabled={busy} tabIndex={reading ? -1 : undefined} onClick={() => act(() => setStatus(entry, "PAUSED"))}>Pausar</button>
            )}
            {(entry.status === "PAUSED" || entry.status === "ABANDONED") && (
              <button type="button" disabled={busy} tabIndex={reading ? -1 : undefined} onClick={() => act(() => setStatus(entry, "READING"))}>Retomar</button>
            )}
            {(entry.status === "READING" || entry.status === "PAUSED") && (
              <button type="button" disabled={busy} tabIndex={reading ? -1 : undefined} onClick={() => act(() => setStatus(entry, "ABANDONED"))}>Abandonar</button>
            )}
            {(entry.status === "READ" || entry.status === "ABANDONED") && (
              <button type="button" disabled={busy} tabIndex={reading ? -1 : undefined} onClick={() => act(() => reread(entry))}>Ler de novo</button>
            )}
            <button type="button" tabIndex={reading ? -1 : undefined} onClick={() => setReading("history")}>
              {entry.status === "WANT_TO_READ" ? "Páginas da edição" : "Histórico"}
            </button>
            {actionError && <p className="fb-error" role="alert">{actionError}</p>}
          </div>
        )}
      </div>

      {reading && phase === "idle" && (
        <>
          <button type="button" className="fb-close" aria-label={from === "cover" ? "Fechar" : "Devolver o livro à estante"} onClick={() => startReturn()}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
          <div className="fb-reading-title" style={{ left: layout.title.left, top: layout.title.top, width: layout.title.width }}>
            <p className="fb-reading-title__name">{entry.book.title}</p>
            <p className="fb-reading-title__author">{entry.book.author}</p>
          </div>
        </>
      )}
      {reading && phase === "idle" && (
        <div
          className={`fb-reading${layout.panel.wide ? " is-wide" : ""}`}
          style={{ left: layout.panel.left, top: layout.panel.top, maxHeight: layout.panel.maxHeight, "--dial": `${layout.panel.dial}px` }}
        >
          {reading === "history" ? (
            <ReadingHistory entry={entry} onDone={() => setReading(false)} />
          ) : (
            <QuickReading entry={entry} startLogging={reading === "log"} onDone={() => startReturn()} onBack={() => setReading(false)} />
          )}
        </div>
      )}
    </div>,
    document.body,
  );
}
