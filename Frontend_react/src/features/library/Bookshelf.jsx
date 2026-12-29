import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { coverColor, inkFor } from "@/lib/coverColor";
import { groupIntoShelves, shelfDisplayTitle, spineWidth, statusLabel } from "@/lib/books";
import { useShelfDrag } from "./useShelfDrag";
import { useShelfParallax } from "./useShelfParallax";
import FloatingBook from "./FloatingBook";

// Lombadas em tons quentes e foscos (sem azul), alinhadas à paleta do sistema.
const SPINE_COLORS = ["#98543f", "#59694f", "#b07a2a", "#7d4a6b", "#8a8a3c", "#7a2f3a", "#a05a2c", "#4a6b4f"];
const STATUS_MARK = { READ: "✓", READING: "◐", PAUSED: "‖", ABANDONED: "×", WANT_TO_READ: "+" };

const spineColor = (shelf, index) => SPINE_COLORS[(shelf * 3 + index) % SPINE_COLORS.length];
const spineHeight = (shelf, index) => 188 + ((shelf * 7 + index * 13) % 5) * 12;

/** Cor da lombada: a predominante da capa; enquanto não carrega (ou se não der para ler), uma cor da paleta. */
function useSpineColor(url, fallback) {
  const [color, setColor] = useState(null);
  useEffect(() => {
    let active = true;
    coverColor(url).then((value) => {
      if (active) setColor(value);
    });
    return () => {
      active = false;
    };
  }, [url]);
  return color || fallback;
}

/**
 * A capa original na lombada: uma faixa do centro da capa preenche o livro. Sem capa, ou se a imagem
 * não abrir, a lombada fica só com a cor (a predominante da capa ou uma da paleta).
 */
function SpineArt({ url }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return null;
  return (
    <span className="lib-spine__art" aria-hidden="true">
      <img src={url} alt="" decoding="async" loading="lazy" draggable="false" onError={() => setFailed(true)} />
    </span>
  );
}

function Spine({ entry, color: fallback, height, index, className = "", ...props }) {
  const color = useSpineColor(entry.book.cover_url, fallback);
  return (
    <button
      type="button"
      className={`lib-spine is-${entry.status.toLowerCase()} ${entry.book.cover_url ? "has-art" : ""} ${className}`.trim()}
      style={{ "--spine-color": color, "--spine-ink": inkFor(color), "--spine-height": `${height}px`, "--spine-width": `${spineWidth(entry.book.total_pages)}px`, "--i": index }}
      aria-label={`${entry.book.title}, de ${entry.book.author}. ${statusLabel(entry.status)}.`}
      title={`${entry.book.title} — ${entry.book.author}`}
      {...props}
    >
      <SpineArt url={entry.book.cover_url} />
      <span className="lib-spine__title">{shelfDisplayTitle(entry.book.title)}</span>
      <span className="lib-spine__status" aria-hidden="true">{STATUS_MARK[entry.status]}</span>
    </button>
  );
}

/** Estante limpa: prateleiras finas com lombadas; arrastar só funciona sem filtros ativos. */
const THROW_MS = 520;

export default function Bookshelf({ entries, canReorder, reload, openId = null, onOpened, onRemove }) {
  const [request, setRequest] = useState(null); // livro solto numa lateral, esperando a confirmação
  const [thrown, setThrown] = useState(null); // livro já confirmado, saindo voando pela lateral
  const [removeError, setRemoveError] = useState("");
  const [viewing, setViewing] = useState(null); // { entry, color }: livro fora da estante, em 3D
  const confirmRef = useRef(null);
  const shelfRef = useRef(null);
  const spineOf = (id) => shelfRef.current?.querySelector(`.lib-slot[data-entry-id="${id}"] .lib-spine`) ?? null;
  // Um clique tira o livro da estante em 3D.
  const pullOut = (entry) => {
    const color = spineOf(entry.id)?.style.getPropertyValue("--spine-color") || "#80563e";
    setViewing({ entry, color });
  };
  const putBack = (after) => {
    const id = viewing?.entry.id;
    setViewing(null);
    if (after) after();
    else window.requestAnimationFrame(() => spineOf(id)?.focus({ preventScroll: true }));
  };
  const shelf = useShelfDrag({ entries, enabled: canReorder && !thrown, reload, openBook: pullOut, onRemoveRequest: setRequest });
  const { drag, overShelf, overPosition, swapTargetId, movingBookId, handlers, zone } = shelf;
  const dragId = drag?.entry.id ?? null;
  useShelfParallax(shelfRef, !drag && !viewing);

  // Pedido de fora (o "Ler agora" do Início): tira esse livro da estante em 3D assim que ele aparece.
  useEffect(() => {
    if (!openId) return;
    const entry = entries.find((item) => item.id === openId);
    if (!entry) return;
    const spine = shelfRef.current?.querySelector(`.lib-slot[data-entry-id="${entry.id}"] .lib-spine`);
    spine?.scrollIntoView({ block: "center", behavior: "instant" });
    setViewing({ entry, color: spine?.style.getPropertyValue("--spine-color") || "#80563e" });
    onOpened?.();
  }, [openId, entries, onOpened]);

  useEffect(() => {
    const dialog = confirmRef.current;
    if (request && dialog && !dialog.open) dialog.showModal();
  }, [request]);

  /** Confirmado: o livro voa para fora da estante e, ao fim da animação, é retirado da biblioteca. */
  async function confirmRemoval() {
    const current = request;
    confirmRef.current?.close();
    setRequest(null);
    setRemoveError("");
    setThrown(current);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    await new Promise((resolve) => window.setTimeout(resolve, reduced ? 0 : THROW_MS));
    try {
      await onRemove(current.entry);
    } catch (error) {
      setRemoveError(error.message);
    } finally {
      setThrown(null);
    }
  }

  // Só durante o arraste: diz o que acontece ao soltar.
  const hint = drag
    ? zone
      ? "Solte para retirar este livro da estante."
      : swapTargetId
      ? "Solte sobre o livro destacado para trocar os dois de lugar."
      : "Solte entre dois livros ou no fim da prateleira para inserir."
    : "";

  return (
    <div ref={shelfRef} className={`lib-shelf${drag ? " is-dragging" : ""}`} aria-label="Estante da sua biblioteca">
      {drag && (
        <>
          <span className={`lib-zone lib-zone--left${zone === "left" ? " is-active" : ""}`} aria-hidden="true"><b>Retirar</b></span>
          <span className={`lib-zone lib-zone--right${zone === "right" ? " is-active" : ""}`} aria-hidden="true"><b>Retirar</b></span>
        </>
      )}
      {groupIntoShelves(entries).map((row, rowIndex) => {
        const count = row.filter((entry) => entry.id !== dragId).length;
        let visibleIndex = 0;
        return (
          <section
            className={`lib-row${overShelf === row.shelfIndex ? " is-drop-target" : ""}`}
            key={row.shelfIndex}
            aria-label={`Prateleira ${rowIndex + 1}`}
            data-shelf-index={row.shelfIndex}
          >
            <div className="lib-row__books">
              {count === 0 && <span className="lib-row__empty">Arraste um livro para esta prateleira</span>}
              {overShelf === row.shelfIndex && overPosition === 0 && count === 0 && <span className="lib-marker" aria-hidden="true" />}
              {row.map((entry, index) => {
                const isSource = entry.id === dragId;
                const logical = isSource ? -1 : visibleIndex++;
                const color = spineColor(row.shelfIndex, index);
                const height = spineHeight(row.shelfIndex, index);
                const classes = [
                  isSource ? "is-source" : "",
                  thrown?.entry.id === entry.id || viewing?.entry.id === entry.id ? "is-gone" : "",
                  movingBookId === entry.id ? "is-moving" : "",
                  swapTargetId === entry.id ? "is-swap-target" : "",
                  overShelf === row.shelfIndex && overPosition === logical ? "is-insert-target" : "",
                ].join(" ");
                return (
                  <div className="lib-slot" data-entry-id={entry.id} key={entry.id}>
                    <Spine
                      entry={entry}
                      color={color}
                      height={height}
                      index={index}
                      className={classes}
                      disabled={movingBookId === entry.id}
                      aria-haspopup="dialog"
                      onPointerDown={(event) => handlers.onPointerDown(event, entry, event.currentTarget.style.getPropertyValue("--spine-color") || color, height)}
                      onPointerMove={handlers.onPointerMove}
                      onPointerUp={handlers.onPointerUp}
                      onPointerCancel={handlers.onPointerCancel}
                      onClick={() => handlers.onClick(entry)}
                    />
                  </div>
                );
              })}
              {overShelf === row.shelfIndex && overPosition === count && count > 0 && <span className="lib-marker" aria-hidden="true" />}
            </div>
            <div className="lib-plank" aria-hidden="true" />
          </section>
        );
      })}
      {drag &&
        createPortal(
          <div
            className={`lib-spine lib-spine--preview ${drag.entry.book.cover_url ? "has-art" : ""}`}
            aria-hidden="true"
            style={{ left: drag.x, top: drag.y, "--spine-color": drag.color, "--spine-ink": inkFor(drag.color), "--spine-height": `${drag.height}px`, "--spine-width": `${spineWidth(drag.entry.book.total_pages)}px` }}
          >
            <SpineArt url={drag.entry.book.cover_url} />
            <span className="lib-spine__title">{shelfDisplayTitle(drag.entry.book.title)}</span>
          </div>,
          document.body,
        )}
      {thrown &&
        createPortal(
          <div
            className={`lib-spine lib-spine--preview lib-spine--thrown lib-spine--thrown-${thrown.side} ${thrown.entry.book.cover_url ? "has-art" : ""}`}
            aria-hidden="true"
            style={{ left: thrown.x, top: thrown.y, "--spine-color": thrown.color, "--spine-ink": inkFor(thrown.color), "--spine-height": `${thrown.height}px`, "--spine-width": `${spineWidth(thrown.entry.book.total_pages)}px` }}
          >
            <SpineArt url={thrown.entry.book.cover_url} />
            <span className="lib-spine__title">{shelfDisplayTitle(thrown.entry.book.title)}</span>
          </div>,
          document.body,
        )}
      {viewing && (
        <FloatingBook
          key={viewing.entry.id}
          entry={viewing.entry}
          color={viewing.color}
          getSpineRect={() => spineOf(viewing.entry.id)?.getBoundingClientRect() ?? null}
          onReturned={putBack}
        />
      )}
      <dialog ref={confirmRef} className="lib-confirm" aria-labelledby="lib-confirm-title" onClose={() => setRequest(null)}>
        {request && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              confirmRemoval();
            }}
          >
            <h2 id="lib-confirm-title">Retirar da estante?</h2>
            <p><strong>{request.entry.book.title}</strong> sai da sua estante. As páginas lidas e a avaliação deste livro serão apagadas, e a obra continua no catálogo.</p>
            <div className="lib-confirm__actions">
              <button type="button" className="lib-confirm__cancel" onClick={() => confirmRef.current?.close()}>Cancelar</button>
              <button type="submit" className="lib-confirm__ok" autoFocus>Retirar livro</button>
            </div>
          </form>
        )}
      </dialog>
      <p className="lib-hint" aria-live="polite" hidden={!hint}>{hint}</p>
      {(shelf.error || removeError) && <p className="lib-error" role="alert">{shelf.error || removeError}</p>}
    </div>
  );
}
