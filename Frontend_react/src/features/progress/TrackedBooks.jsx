import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { coverColor, inkFor } from "@/lib/coverColor";
import { hdCover, normalizeCatalogMatch, spineWidth, statusLabel } from "@/lib/books";
import useCatalogSearch from "@/features/catalog/useCatalogSearch";
import PageLogForm from "@/features/reading/PageLogForm";
import "@/features/library/book3d.css";

const BOOK_W = 128;
const BOOK_H = 192;
const SPINE_REFERENCE_HEIGHT = 212; // mesma escala de grossura da estante
const REST_RY = -26;
const FALLBACK_COLOR = "#7a4a3a";

const number = (value) => Number(value).toLocaleString("pt-BR");
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Data (dd/mm) daqui a `days` dias. */
function dateIn(days) {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return day.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "");
}

/** Situação de um livro, a mesma usada no diagnóstico. */
export function bookState(item) {
  if (item.status === "READ" || item.percent === 100) return { id: "done", label: "Concluído" };
  if (item.days_since_last === null) return { id: "new", label: "Ainda sem registro" };
  if (item.days_since_last >= 7) return { id: "stalled", label: `Parado há ${item.days_since_last} dias` };
  if (item.percent !== null && item.percent >= 85) return { id: "close", label: "Reta final" };
  if (item.period.pages > 0 || item.period.minutes > 0) return { id: "active", label: "Em andamento" };
  return { id: "idle", label: item.days_since_last === 0 ? "Lido hoje" : `Último registro há ${item.days_since_last} ${item.days_since_last === 1 ? "dia" : "dias"}` };
}

function useCoverColor(url) {
  const [color, setColor] = useState(FALLBACK_COLOR);
  useEffect(() => {
    let active = true;
    coverColor(url).then((value) => { if (active && value) setColor(value); });
    return () => { active = false; };
  }, [url]);
  return color;
}

/**
 * Livro em 3D (mesmo modelo da estante, em tamanho de cartão): arrastar gira, soltar volta à pose.
 * O marcador sai do miolo na altura do progresso.
 */
function Book3D({ book, percent }) {
  const color = useCoverColor(book.cover_url);
  const [coverFailed, setCoverFailed] = useState(false);
  const bookRef = useRef(null);
  const drag = useRef(null);
  const depth = Math.round(clamp((spineWidth(book.total_pages) / SPINE_REFERENCE_HEIGHT) * BOOK_H, 12, BOOK_W * 0.5));

  const pose = (ry, rx = 6, animate = false) => {
    if (!bookRef.current) return;
    bookRef.current.style.transition = animate ? "transform 0.7s cubic-bezier(0.16, 0.84, 0.28, 1)" : "none";
    bookRef.current.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
  };

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    drag.current = { x: event.clientX, y: event.clientY, ry: REST_RY, rx: 6 };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event) => {
    if (!drag.current) return;
    const ry = drag.current.ry + (event.clientX - drag.current.x) * 0.9;
    const rx = clamp(drag.current.rx - (event.clientY - drag.current.y) * 0.4, -30, 30);
    pose(ry, rx);
  };
  const release = () => {
    if (!drag.current) return;
    drag.current = null;
    pose(REST_RY, 6, true);
  };

  return (
    <div
      className="tb-book"
      style={{ "--w": `${BOOK_W}px`, "--h": `${BOOK_H}px` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      aria-hidden="true"
    >
      <div ref={bookRef} className="b3d-book tb-book__model" style={{ "--depth": `${depth}px`, "--book-color": color, "--book-ink": inkFor(color) }}>
        <div className="b3d-face b3d-front">
          {book.cover_url && !coverFailed ? (
            <img src={hdCover(book.cover_url)} alt="" draggable="false" onError={() => setCoverFailed(true)} />
          ) : (
            <div className="b3d-plain"><strong>{book.title}</strong><span>{book.author}</span></div>
          )}
          <i className="b3d-hinge" />
          <i className="b3d-sheen" />
        </div>
        <div className="b3d-face b3d-back"><span>{book.author}</span></div>
        <div className="b3d-face b3d-spine"><span>{book.title}</span></div>
        <div className="b3d-face b3d-pages b3d-pages--side" />
        <div className="b3d-face b3d-pages b3d-pages--top" />
        <div className="b3d-face b3d-pages b3d-pages--bottom" />
        {percent > 0 && percent < 100 && (
          <i className="b3d-mark tb-book__mark" style={{ "--mark-z": `${depth / 2 - 3 - ((depth - 6) * percent) / 100}px` }} />
        )}
      </div>
      <span className="tb-book__shadow" />
    </div>
  );
}

function BookCard({ item, periodNoun, onSavePage, onRemove, index }) {
  const [editing, setEditing] = useState(false);
  const state = bookState(item);
  const percent = item.percent ?? 0;
  const total = item.book.total_pages;

  async function save(entry, page) {
    await onSavePage(entry, page);
    setEditing(false);
  }

  return (
    <li className={`tb-card is-${state.id}`} style={{ "--k": index }}>
      <Book3D book={item.book} percent={item.percent} />
      <div className="tb-card__body">
        <span className={`tb-state is-${state.id}`}>{state.label}</span>
        <h3>{item.book.title}</h3>
        <p className="tb-author">{item.book.author}</p>

        <div className="tb-progress" role="progressbar" aria-label={`Progresso de ${item.book.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <i style={{ width: `${percent}%` }} />
        </div>
        <p className="tb-progress__text">
          <strong>{item.percent !== null ? `${item.percent}%` : "—"}</strong>
          <span>{total ? `pág. ${number(item.pages_read)} de ${number(total)}` : `pág. ${number(item.pages_read)}`}</span>
        </p>

        <dl className="tb-facts">
          <div><dt>{periodNoun}</dt><dd>{item.period.pages > 0 ? `+${number(item.period.pages)} pág.` : "—"}{item.period.minutes > 0 ? ` · ${item.period.minutes} min` : ""}</dd></div>
          <div>
            <dt>Previsão</dt>
            <dd>
              {state.id === "done"
                ? "Terminado"
                : item.eta_days
                  ? `~${dateIn(item.eta_days)}`
                  : "Sem ritmo ainda"}
            </dd>
          </div>
        </dl>

        {editing ? (
          <PageLogForm pagesRead={item.pages_read} total={total} bookId={item.book.id} onSave={(page) => save(item, page)} onCancel={() => setEditing(false)} />
        ) : (
          <div className="tb-actions">
            {state.id !== "done" && <button type="button" className="prog-solid" onClick={() => setEditing(true)}>Registrar página</button>}
            <button type="button" className="prog-ghost" onClick={() => onRemove(item)} aria-label={`Parar de acompanhar ${item.book.title}`}>
              {state.id === "done" ? "Tirar daqui" : "Remover"}
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

/** Lista para escolher uma leitura da biblioteca (diálogo modal, com busca). */
const workKey = (book) => `${normalizeCatalogMatch(book.title)}|${normalizeCatalogMatch(book.author)}`;

/**
 * Escolher a próxima leitura: primeiro os livros da biblioteca; ao digitar, o catálogo inteiro aparece junto
 * (busca enquanto digita, Enter escolhe o primeiro). Um livro novo pergunta em que página a pessoa está.
 */
function AddReadingDialog({ candidates, tracked, onPick, onAddFromCatalog, onSavePage, onClose, onExplore }) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState("");
  const [started, setStarted] = useState(null); // livro recém-adicionado, esperando a página atual
  const panelRef = useRef(null);
  const catalog = useCatalogSearch(query);

  const text = normalizeCatalogMatch(query);
  const filtered = useMemo(
    () => (text ? candidates.filter((item) => normalizeCatalogMatch(`${item.book.title} ${item.book.author}`).includes(text)) : candidates),
    [candidates, text],
  );
  // Do catálogo, só o que ainda não aparece acima (nem já está sendo acompanhado).
  const fromCatalog = useMemo(() => {
    const known = new Set([...candidates, ...tracked].map((item) => workKey(item.book)));
    return catalog.results.filter((book) => !known.has(workKey(book))).slice(0, 8);
  }, [catalog.results, candidates, tracked]);

  useEffect(() => {
    const previous = document.activeElement;
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    panelRef.current?.querySelector("input, button")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  async function run(key, action) {
    setBusy(key);
    setError("");
    try {
      await action();
    } catch (pickError) {
      setError(pickError.message);
      setBusy(null);
    }
  }

  const pick = (item) => run(item.entry, () => onPick(item));
  const pickCatalog = (book) => run(book.id, async () => {
    setStarted(await onAddFromCatalog(book));
    setBusy(null);
  });

  function onSearchKey(event) {
    if (event.key !== "Enter" || busy !== null) return;
    event.preventDefault();
    if (filtered[0] && text) pick(filtered[0]);
    else if (fromCatalog[0]) pickCatalog(fromCatalog[0]);
  }

  const cover = (url) => <span className="tb-dialog__cover">{url ? <img src={url} alt="" /> : null}</span>;

  return createPortal(
    <div className="tb-dialog" role="presentation" onClick={onClose}>
      <div ref={panelRef} className="tb-dialog__panel" role="dialog" aria-modal="true" aria-labelledby="tb-dialog-title" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2 id="tb-dialog-title">{started ? started.book.title : "Adicionar leitura"}</h2>
          <button type="button" className="tb-dialog__close" aria-label="Fechar" onClick={onClose}>×</button>
        </header>

        {started ? (
          <PageLogForm
            pagesRead={0}
            total={started.book.total_pages}
            initialMode="page"
            lead="Entrou nas suas leituras. Em que página você está?"
            cancelLabel="Começo do zero"
            onSave={async (page) => {
              await onSavePage(started, page);
              onClose();
            }}
            onCancel={onClose}
          />
        ) : (
          <>
            <input
              className="tb-dialog__search"
              type="search"
              placeholder="Buscar na biblioteca ou no catálogo"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onSearchKey}
              aria-label="Buscar na biblioteca ou no catálogo"
            />
            <ul className="tb-dialog__list">
              {filtered.length > 0 && text && <li className="tb-dialog__group">Na sua biblioteca</li>}
              {filtered.map((item) => (
                <li key={item.entry}>
                  <button type="button" onClick={() => pick(item)} disabled={busy !== null}>
                    {cover(item.book.cover_url)}
                    <span className="tb-dialog__text">
                      <strong>{item.book.title}</strong>
                      <small>{item.book.author} · {statusLabel(item.status)}{item.book.total_pages ? ` · ${item.pages_read}/${item.book.total_pages} pág.` : ""}</small>
                    </span>
                    <span className="tb-dialog__add">{busy === item.entry ? "…" : "+"}</span>
                  </button>
                </li>
              ))}

              {text.length >= 2 && (
                <>
                  <li className="tb-dialog__group">Do catálogo{catalog.loading ? " · buscando…" : ""}</li>
                  {fromCatalog.map((book) => (
                    <li key={`c-${book.id}`}>
                      <button type="button" onClick={() => pickCatalog(book)} disabled={busy !== null}>
                        {cover(book.cover_url)}
                        <span className="tb-dialog__text">
                          <strong>{book.title}</strong>
                          <small>{book.author}{book.total_pages ? ` · ${book.total_pages} pág.` : ""}</small>
                        </span>
                        <span className="tb-dialog__add">{busy === book.id ? "…" : "+"}</span>
                      </button>
                    </li>
                  ))}
                  {!catalog.loading && !fromCatalog.length && <li className="tb-dialog__empty">Nada novo no catálogo com “{query.trim()}”.</li>}
                </>
              )}

              {!text && !candidates.length && (
                <li className="tb-dialog__empty">
                  Digite o título ou o autor para buscar no catálogo, ou{" "}
                  <button type="button" className="prog-link" onClick={onExplore}>explore as obras</button>.
                </li>
              )}
              {text && text.length < 2 && !filtered.length && <li className="tb-dialog__empty">Nenhum livro encontrado.</li>}
            </ul>
            {catalog.error && <p className="tb-error" role="alert">{catalog.error}</p>}
          </>
        )}
        {error && <p className="tb-error" role="alert">{error}</p>}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Leituras acompanhadas: cada livro em 3D com o próprio progresso, e um espaço para somar outra leitura.
 */
export default function TrackedBooks({ books, candidates, periodNoun, onAdd, onAddFromCatalog, onRemove, onSavePage, onExplore, openSignal = 0 }) {
  const [adding, setAdding] = useState(false);

  // Outro ponto da página (o diagnóstico vazio) pode pedir para abrir a escolha de leitura.
  useEffect(() => {
    if (openSignal) setAdding(true);
  }, [openSignal]);

  async function pick(item) {
    await onAdd(item);
    setAdding(false);
  }

  return (
    <section className="tb" aria-labelledby="tracked-books-title">
      <div className="tb__head">
        <h2 id="tracked-books-title" className="prog-section-title">Suas leituras</h2>
        {books.length > 0 && <button type="button" className="prog-ghost" onClick={() => setAdding(true)}>+ Adicionar leitura</button>}
      </div>

      <ul className="tb-list">
        {books.map((item, index) => (
          <BookCard key={item.entry} item={item} index={index} periodNoun={periodNoun} onSavePage={onSavePage} onRemove={onRemove} />
        ))}
        {books.length === 0 && (
          <li className="tb-empty">
            <button type="button" onClick={() => setAdding(true)}>
              <span className="tb-empty__ghost" aria-hidden="true"><i /><i /><i /></span>
              <strong>Adicione o livro que você está lendo</strong>
              <span>Acompanhe o avanço de cada leitura aqui; o diagnóstico soma o progresso de todas.</span>
            </button>
          </li>
        )}
        {books.length > 0 && books.length < 3 && (
          <li className="tb-slot">
            <button type="button" onClick={() => setAdding(true)}>
              <span aria-hidden="true">+</span>
              Adicionar uma {books.length === 1 ? "segunda" : "terceira"} leitura
            </button>
          </li>
        )}
      </ul>

      {adding && (
        <AddReadingDialog
          candidates={candidates}
          tracked={books}
          onPick={pick}
          onAddFromCatalog={onAddFromCatalog}
          onSavePage={onSavePage}
          onClose={() => setAdding(false)}
          onExplore={onExplore}
        />
      )}
    </section>
  );
}
