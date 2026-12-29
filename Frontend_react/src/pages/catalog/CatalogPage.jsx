import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useLibrary } from "@/app/LibraryContext";
import BookArt, { artColor } from "@/features/catalog/BookArt";
import StarRating from "@/features/catalog/StarRating";
import useInstantCatalog from "@/features/catalog/useInstantCatalog";
import IsbnScanner, { canScanIsbn } from "@/features/catalog/IsbnScanner";
import CatalogStart from "./CatalogStart";
import FloatingBook from "@/features/library/FloatingBook";
import AddToShelf from "@/features/catalog/AddToShelf";
import { apiRequest } from "@/lib/api";
import { externalBookImportPayload, normalizeCatalogMatch, statusLabel } from "@/lib/books";
import "./catalog.css";

const SORTS = [
  ["relevance", "Relevância"],
  ["popular", "Mais lidos"],
  ["rating", "Mais bem avaliados"],
];

/**
 * Explorar obras, no modelo da busca da Netflix:
 * - um campo só, sem botão: os resultados mudam enquanto a pessoa digita (e ficam no endereço, ?q=);
 * - sem busca, só o campo; com busca, a grade de capas;
 * - acima da grade, "Explorar obras relacionadas a:" sugere autores que apareceram nos resultados;
 * - passar o mouse amplia a capa e mostra os detalhes e a ação (pôr na estante ou abrir);
 * - a grade carrega mais obras ao chegar ao fim; sem resultado, sugestões do que tentar.
 */
export default function CatalogPage() {
  const navigate = useNavigate();
  const { entries: libraryEntries, addEntry } = useLibrary();
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const [sort, setSortChoice] = useState("relevance");
  const [portuguese, setPortuguese] = useState(false);
  const [addingBook, setAddingBook] = useState(null);
  const [addedBooks, setAddedBooks] = useState({});
  const [feedback, setFeedback] = useState({});
  const [scanning, setScanning] = useState(false);
  const [viewing, setViewing] = useState(null); // obra aberta em 3D, saindo da própria capa
  const inputRef = useRef(null);
  const sentinelRef = useRef(null);

  const search = useInstantCatalog({ query, sort, portuguese });
  const searching = search.active;
  const ranked = sort !== "relevance";

  /** Atualiza a busca no endereço (substitui o histórico enquanto digita). */
  const updateParams = useCallback(
    (next) => {
      const merged = { q: query, ...next };
      const clean = Object.fromEntries(Object.entries(merged).filter(([, value]) => value));
      setParams(clean, { replace: true });
    },
    [query, setParams],
  );

  const foundIsbn = useCallback((isbn) => {
    setScanning(false);
    setSortChoice("relevance");
    updateParams({ q: isbn });
  }, [updateParams]);
  const closeScanner = useCallback(() => setScanning(false), []);

  // Rolagem infinita: ao chegar perto do fim da grade, pede a próxima página.
  const { hasNext, loadingMore, loadMore } = search;
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasNext || loadingMore) return undefined;
    const observer = new IntersectionObserver((items) => items.some((item) => item.isIntersecting) && loadMore(), { rootMargin: "600px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNext, loadingMore, loadMore]);

  // Selo "na sua estante": mesmo livro (id) ou mesma obra (título + autor).
  const shelfStatus = useMemo(() => {
    const byId = new Map();
    const byWork = new Map();
    for (const entry of libraryEntries) {
      byId.set(entry.book.id, entry.status);
      byWork.set(`${normalizeCatalogMatch(entry.book.title)}|${normalizeCatalogMatch(entry.book.author)}`, entry.status);
    }
    return (book) => byId.get(book.id) || byWork.get(`${normalizeCatalogMatch(book.title)}|${normalizeCatalogMatch(book.author)}`);
  }, [libraryEntries]);

  // Resultados limpos: sem a edição de "Autor desconhecido" quando a mesma obra aparece com autor e,
  // na relevância, as edições com capa antes das sem capa (a ordem entre elas não muda).
  const results = useMemo(() => {
    const titlesWithAuthor = new Set(
      search.results.filter((book) => book.author && book.author !== "Autor desconhecido").map((book) => normalizeCatalogMatch(book.title)),
    );
    const kept = search.results.filter(
      (book) => !(book.author === "Autor desconhecido" || !book.author) || !titlesWithAuthor.has(normalizeCatalogMatch(book.title)),
    );
    if (ranked) return kept;
    return [...kept.filter((book) => book.cover_url), ...kept.filter((book) => !book.cover_url)];
  }, [search.results, ranked]);

  // "Explorar obras relacionadas a:" os autores que mais aparecem nos resultados (fora o que já foi digitado).
  // A mesma pessoa com grafias diferentes ("Machado de Assis", "Machado De Assis") conta uma vez, na grafia mais comum.
  const related = useMemo(() => {
    const typed = normalizeCatalogMatch(query);
    const groups = new Map();
    for (const book of results.slice(0, 24)) {
      const author = String(book.author || "").split(",")[0].trim();
      const key = normalizeCatalogMatch(author);
      if (!author || author === "Autor desconhecido" || key === typed) continue;
      const group = groups.get(key) || { count: 0, spellings: new Map() };
      group.count += 1;
      group.spellings.set(author, (group.spellings.get(author) || 0) + 1);
      groups.set(key, group);
    }
    return [...groups.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map((group) => [...group.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0]);
  }, [results, query]);

  /**
   * Adiciona a obra na estante. Sem contexto, entra como "Quero ler"; com ele, já com a situação, a página
   * e o total da edição escolhidos no livro aberto. Se já estiver lá, só marca como adicionada.
   */
  async function addBook(book, context = { status: "WANT_TO_READ" }) {
    setAddingBook(book.id);
    setFeedback((current) => ({ ...current, [book.id]: "" }));
    try {
      const catalogBook = book.is_external
        ? await apiRequest("/books/import/", { method: "POST", body: JSON.stringify(externalBookImportPayload(book)) })
        : book;
      // O total da edição só fica guardado à parte quando difere do catálogo (o livro importado pode ter outro).
      const body = { book_id: catalogBook.id, ...context };
      if (body.page_count === catalogBook.total_pages) delete body.page_count;
      const createdEntry = await apiRequest("/library/", { method: "POST", body: JSON.stringify(body) });
      setAddedBooks((current) => ({ ...current, [book.id]: createdEntry.id }));
      addEntry(createdEntry);
    } catch (requestError) {
      const message = String(requestError.message);
      if (/já est[aá] na sua biblioteca/i.test(message)) setAddedBooks((current) => ({ ...current, [book.id]: true }));
      else setFeedback((current) => ({ ...current, [book.id]: message }));
    } finally {
      setAddingBook(null);
    }
  }

  /** Livro que já está na estante: leva até ele, aberto em 3D. */
  function openOnShelf(book) {
    const entry = libraryEntries.find((item) => item.book.id === book.id || (
      normalizeCatalogMatch(item.book.title) === normalizeCatalogMatch(book.title)
      && normalizeCatalogMatch(item.book.author) === normalizeCatalogMatch(book.author)
    ));
    navigate("/biblioteca", entry ? { state: { open: entry.id } } : undefined);
  }

  // A capa pode estar nos resultados ou nos mais lidos, antes da busca.
  const tileOf = (id) => document.querySelector(`#library-content [data-book-id="${CSS.escape(String(id))}"] .cat-tile__card`);

  function clearSearch() {
    updateParams({ q: "" });
    inputRef.current?.focus();
  }

  return (
    <section id="library-content" className="cat" aria-labelledby="explore-title">
      <header className="cat-header">
        <h1 id="explore-title">Encontre sua próxima leitura</h1>
      </header>

      <form className="cat-search" role="search" onSubmit={(event) => { event.preventDefault(); inputRef.current?.blur(); }}>
        <label className="cat-search__field">
          <span className="cat-sr-only">Buscar obras</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => updateParams({ q: event.target.value })}
            onKeyDown={(event) => { if (event.key === "Escape" && query) { event.preventDefault(); clearSearch(); } }}
            placeholder="Títulos, autores ou ISBN"
            autoComplete="off"
            spellCheck="false"
            enterKeyHint="search"
          />
          {query && (
            <button type="button" className="cat-search__clear" onClick={clearSearch} aria-label="Limpar a busca">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>
            </button>
          )}
        </label>
        {canScanIsbn && (
          <button type="button" className="cat-search__scan" onClick={() => setScanning(true)} aria-label="Ler código de barras do livro" title="Ler código de barras (ISBN)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7V5h3M17 5h3v2M20 17v2h-3M7 19H4v-2M7 9v6M10 9v6M13 9v6M16.5 9v6" /></svg>
          </button>
        )}
      </form>

      {!searching ? (
        query.trim().length === 1 ? (
          <p className="cat-muted cat-hint">Digite mais uma letra para buscar.</p>
        ) : (
          <CatalogStart
            onSearch={(name) => { setSortChoice("relevance"); updateParams({ q: name }); }}
            onOpen={setViewing}
            viewingId={viewing?.id}
          />
        )
      ) : (
        <section className="cat-results" aria-label={`Resultados para ${query.trim()}`} aria-busy={search.loading}>

          {related.length > 0 && !search.loading && (
            <nav className="cat-related" aria-label="Buscas relacionadas">
              <span>Explorar obras relacionadas a:</span>
              <ul>
                {related.map((author) => (
                  <li key={author}><button type="button" onClick={() => { setSortChoice("relevance"); updateParams({ q: author }); }}>{author}</button></li>
                ))}
              </ul>
            </nav>
          )}

          <div className="cat-toolbar">
            <div className="cat-sort" role="radiogroup" aria-label="Ordenar obras">
              {SORTS.map(([value, label]) => (
                <button key={value} type="button" role="radio" aria-checked={sort === value} className={sort === value ? "is-on" : ""} onClick={() => setSortChoice(value)}>
                  {label}
                </button>
              ))}
            </div>
            <label className="cat-toggle">
              <input type="checkbox" checked={portuguese} onChange={(event) => setPortuguese(event.target.checked)} />
              <span aria-hidden="true" />
              Com edição em português
            </label>
          </div>

          {search.warning && <p className="cat-note" role="status">{search.warning}</p>}
          {search.error && <p className="cat-error" role="alert">{search.error}</p>}

          {search.loading ? (
            <ul className="cat-grid" aria-hidden="true">
              {Array.from({ length: 12 }, (_, index) => (
                <li key={index} className="cat-skeleton" style={{ "--i": index }}><span /><i /><i /></li>
              ))}
            </ul>
          ) : results.length ? (
            <>
              <ul className="cat-grid" aria-label="Obras encontradas">
                {results.map((book, index) => {
                  const status = shelfStatus(book);
                  const onShelf = Boolean(status || addedBooks[book.id]);
                  const busy = addingBook === book.id;
                  const rating = Number(book.average_rating) || 0;
                  const rank = index + 1;
                  const action = busy ? "Adicionando…" : status ? `${statusLabel(status)} · abrir na estante` : addedBooks[book.id] ? "Na estante · abrir" : "Ver o livro";
                  return (
                    <li key={book.id} data-book-id={book.id} className={`cat-tile${viewing?.id === book.id ? " is-lifted" : ""}`} style={{ "--i": index % 20 }}>
                      <button
                        type="button"
                        className={`cat-tile__card${onShelf ? " is-on-shelf" : ""}`}
                        disabled={busy}
                        aria-label={`${ranked ? `${rank}º. ` : ""}${book.title}, de ${book.author}${book.publication_year ? `, ${book.publication_year}` : ""}. ${onShelf ? "Já está na estante" : "Ver o livro"}`}
                        onClick={() => setViewing(book)}
                      >
                        <BookArt key={book.id} book={book} eager={index < 6} />
                        {ranked && rank <= 10 && <span className="cat-tile__rank" aria-hidden="true">{rank}</span>}
                        {status && <span className="cat-tile__shelf" aria-hidden="true">{statusLabel(status)}</span>}
                        <span className="cat-tile__pop" aria-hidden="true">
                          <strong>{book.title}</strong>
                          <small>{book.author}</small>
                          <span className="cat-tile__meta">
                            {rating > 0 && (
                              <span className="cat-tile__rating"><StarRating value={rating} />{rating.toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}</span>
                            )}
                            {book.publication_year && <span>{book.publication_year}</span>}
                            {book.total_pages && <span>{book.total_pages} p.</span>}
                          </span>
                          <span className="cat-tile__cta">{action}</span>
                        </span>
                      </button>
                      <p className="cat-tile__caption" aria-hidden="true">
                        <strong>{book.title}</strong>
                        <small>{String(book.author || "").split(",")[0]}</small>
                      </p>
                      {feedback[book.id] && <p className="cat-tile__error" role="alert">{feedback[book.id]}</p>}
                    </li>
                  );
                })}
              </ul>
              <div ref={sentinelRef} className="cat-more" aria-live="polite">
                {search.loadingMore && <span className="cat-spinner" role="status" aria-label="Carregando mais obras" />}
                {search.hasNext && !search.loadingMore && <button type="button" className="cat-btn" onClick={search.loadMore}>Carregar mais</button>}
              </div>
              {ranked && search.rankingBasis && <p className="cat-muted cat-basis">Ordem por {search.rankingBasis}.</p>}
            </>
          ) : (
            <div className="cat-empty" aria-live="polite">
              <p className="cat-empty__lead">
                Sua busca por <strong>“{query.trim()}”</strong> não encontrou nenhuma obra.
              </p>
              <p className="cat-empty__title">Sugestões:</p>
              <ul className="cat-empty__tips">
                <li>Confira a grafia ou use outras palavras.</li>
                <li>Busque pelo título, pelo nome do autor ou pelo ISBN.</li>
              </ul>
            </div>
          )}
        </section>
      )}
      {scanning && <IsbnScanner onFound={foundIsbn} onClose={closeScanner} />}
      {viewing && (
        <FloatingBook
          key={viewing.id}
          from="cover"
          entry={{ id: viewing.id, book: viewing, status: null, pages_read: 0 }}
          color={artColor(viewing)}
          getSpineRect={() => tileOf(viewing.id)?.getBoundingClientRect() ?? null}
          onReturned={(after) => {
            const id = viewing.id;
            setViewing(null);
            if (after) after();
            else window.requestAnimationFrame(() => tileOf(id)?.focus({ preventScroll: true }));
          }}
          actions={(close) => {
            const status = shelfStatus(viewing);
            const onShelf = Boolean(status || addedBooks[viewing.id]);
            const busy = addingBook === viewing.id;
            return (
              <>
                {onShelf ? (
                  <>
                    <button type="button" className="fb-btn fb-btn--primary" onClick={() => close(() => openOnShelf(viewing))}>
                      {status ? `${statusLabel(status)} · abrir na estante` : "Na estante · abrir"}
                    </button>
                    <button type="button" className="fb-btn" onClick={() => close()}>Voltar à busca</button>
                  </>
                ) : (
                  <AddToShelf book={viewing} busy={busy} onAdd={(context) => addBook(viewing, context)}>
                    <button type="button" className="fb-btn fb-btn--ghost" onClick={() => close()}>Voltar à busca</button>
                  </AddToShelf>
                )}
                {feedback[viewing.id] && <p className="fb-error" role="alert">{feedback[viewing.id]}</p>}
              </>
            );
          }}
        />
      )}
    </section>
  );
}
