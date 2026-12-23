import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLibrary } from "@/app/LibraryContext";
import { Button } from "@/design-system";
import BookPreviewDialog from "@/features/catalog/BookPreviewDialog";
import { ALL_GENRES, FEATURED_GENRES, GenreArtwork } from "@/features/catalog/genres";
import StarRating from "@/features/catalog/StarRating";
import useCatalogSearch from "@/features/catalog/useCatalogSearch";
import IsbnScanner, { canScanIsbn } from "@/features/catalog/IsbnScanner";
import { apiRequest } from "@/lib/api";
import BookCover from "@/components/BookCover";
import { externalBookImportPayload, normalizeCatalogMatch, statusLabel } from "@/lib/books";
import "./catalog.css";

export default function CatalogPage() {
  const navigate = useNavigate();
  const { entries: libraryEntries, addEntry, showEntry } = useLibrary();
  const openInLibrary = (entry) => {
    showEntry(entry);
    navigate("/biblioteca");
  };
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [submittedGenre, setSubmittedGenre] = useState("");
  const [results, setResults] = useState([]);
  const [page, setPage] = useState(1);
  const [totalBooks, setTotalBooks] = useState(0);
  const [rankingBasis, setRankingBasis] = useState("");
  const [hasNext, setHasNext] = useState(false);
  const [hasPrevious, setHasPrevious] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [addingBook, setAddingBook] = useState(null);
  const [addedBooks, setAddedBooks] = useState({});
  const [feedback, setFeedback] = useState({});
  const [showAllGenres, setShowAllGenres] = useState(false);
  const [selected, setSelected] = useState(null);
  const [failedCovers, setFailedCovers] = useState({});
  const [sort, setSort] = useState("relevance"); // relevance | popular | rating
  const [onlyPortuguese, setOnlyPortuguese] = useState(false);
  const [genreQuery, setGenreQuery] = useState("");
  const resultsRef = useRef(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const closeScanner = useCallback(() => setScanning(false), []);
  // ISBN lido pela câmera: vira uma busca exata, como se a pessoa tivesse digitado.
  const foundIsbn = useCallback((isbn) => {
    setScanning(false);
    setSearch(isbn);
    setSubmittedGenre("");
    setSort("relevance");
    setPage(1);
    scrollToResults.current = true;
    setSubmittedSearch(isbn);
  }, []);
  // Sugestões enquanto digita (fora de um gênero); a busca completa continua no Enter.
  const suggestions = useCatalogSearch(submittedGenre ? "" : search);
  const showSuggestions = suggestOpen && !submittedGenre && search.trim().length >= 2 && search.trim() !== submittedSearch;
  const scrollToResults = useRef(false);

  useEffect(() => {
    if (!submittedSearch && !submittedGenre) return undefined;
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page) });
    if (submittedSearch) params.set("search", submittedSearch);
    if (submittedGenre) params.set("genre", submittedGenre);
    if (sort !== "relevance") params.set("sort", sort);
    if (onlyPortuguese) params.set("lang", "pt");
    setLoading(true);
    setError("");
    apiRequest(`/books/discover/?${params.toString()}`, { signal: controller.signal })
      .then((data) => {
        setResults(data.results || []);
        setTotalBooks(data.count || 0);
        setHasNext(Boolean(data.next));
        setHasPrevious(Boolean(data.previous));
        setRankingBasis(data.ranking_basis || "");
        setError(data.warning || "");
        // Depois de uma busca nova, leva o usuário aos resultados (eles ficam abaixo dos gêneros).
        if (scrollToResults.current) {
          scrollToResults.current = false;
          requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
        }
      })
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [page, submittedSearch, submittedGenre, sort, onlyPortuguese]);

  // Selo "na sua estante" nos resultados: mesmo livro (id) ou mesma obra (título + autor).
  const shelfStatus = useMemo(() => {
    const byId = new Map();
    const byWork = new Map();
    for (const entry of libraryEntries) {
      byId.set(entry.book.id, entry.status);
      byWork.set(`${normalizeCatalogMatch(entry.book.title)}|${normalizeCatalogMatch(entry.book.author)}`, entry.status);
    }
    return (book) => byId.get(book.id) || byWork.get(`${normalizeCatalogMatch(book.title)}|${normalizeCatalogMatch(book.author)}`);
  }, [libraryEntries]);

  function submitSearch(event) {
    event.preventDefault();
    const nextSearch = search.trim();
    if (!nextSearch && !submittedGenre) {
      setError("Digite o título ou autor de uma obra, ou escolha um gênero.");
      setResults([]);
      setTotalBooks(0);
      return;
    }
    setPage(1);
    setSuggestOpen(false);
    scrollToResults.current = true;
    setSubmittedSearch(nextSearch);
    // Com um gênero escolhido, a busca acontece dentro dele; sem gênero, a ordem é a da relevância.
    if (!submittedGenre) setSort("relevance");
  }

  function chooseGenre(name) {
    setError("");
    setPage(1);
    if (submittedGenre === name) {
      setSubmittedGenre("");
      if (!submittedSearch) setResults([]);
      setSort("relevance");
      return;
    }
    scrollToResults.current = true;
    setSubmittedGenre(name);
    if (!submittedSearch) setSort("popular");
  }

  function changeSort(value) {
    setSort(value);
    setPage(1);
  }

  async function addBook(book, requestedCategory) {
    const category = requestedCategory || "WANT_TO_READ";
    if (category === "READ" && !book.total_pages) {
      setFeedback((current) => ({ ...current, [book.id]: "Informe o total de páginas antes de marcar esta obra como lida." }));
      return;
    }
    setAddingBook(book.id);
    setFeedback((current) => ({ ...current, [book.id]: "" }));
    try {
      const catalogBook = book.is_external
        ? await apiRequest("/books/import/", {
          method: "POST",
          body: JSON.stringify(externalBookImportPayload(book)),
        })
        : book;
      const createdEntry = await apiRequest("/library/", {
        method: "POST",
        body: JSON.stringify({
          book_id: catalogBook.id,
          status: category,
          ...(category === "READ" ? { pages_read: book.total_pages } : {}),
        }),
      });
      setAddedBooks((current) => ({ ...current, [book.id]: true }));
      setFeedback((current) => ({ ...current, [book.id]: "Obra adicionada à sua biblioteca." }));
      addEntry(createdEntry);
      if (category === "READING") openInLibrary(createdEntry);
    } catch (requestError) {
      const message = String(requestError.message);
      if (/já est[aá] na sua biblioteca/i.test(message)) {
        setAddedBooks((current) => ({ ...current, [book.id]: true }));
        setFeedback((current) => ({ ...current, [book.id]: "Esta obra já está na sua biblioteca." }));
        if (category === "READING") {
          try {
            const data = await apiRequest(`/library/?search=${encodeURIComponent(book.title)}&page=1`);
            const existingEntry = (data.results || []).find((entry) => (
              normalizeCatalogMatch(entry.book.title) === normalizeCatalogMatch(book.title)
              && normalizeCatalogMatch(entry.book.author) === normalizeCatalogMatch(book.author)
            ));
            if (existingEntry) {
              const readingEntry = existingEntry.status === "WANT_TO_READ"
                ? await apiRequest(`/library/${existingEntry.id}/`, {
                  method: "PATCH",
                  body: JSON.stringify({ pages_read: existingEntry.pages_read || 0, status: "READING" }),
                })
                : existingEntry;
              openInLibrary(readingEntry);
            }
          } catch (lookupError) {
            setFeedback((current) => ({ ...current, [book.id]: lookupError.message }));
          }
        }
      } else {
        setFeedback((current) => ({ ...current, [book.id]: message }));
      }
    } finally {
      setAddingBook(null);
    }
  }

  async function startReading(book) {
    const existingEntry = libraryEntries.find((entry) => entry.book.id === book.id || (
      book.is_external
      && normalizeCatalogMatch(entry.book.title) === normalizeCatalogMatch(book.title)
      && normalizeCatalogMatch(entry.book.author) === normalizeCatalogMatch(book.author)
    ));
    if (!existingEntry) {
      await addBook(book, "READING");
      return;
    }
    if (existingEntry.status === "READING") {
      openInLibrary(existingEntry);
      return;
    }
    if (existingEntry.status !== "WANT_TO_READ") return;
    setAddingBook(book.id);
    setFeedback((current) => ({ ...current, [book.id]: "" }));
    try {
      const updatedEntry = await apiRequest(`/library/${existingEntry.id}/`, {
        method: "PATCH",
        body: JSON.stringify({ pages_read: existingEntry.pages_read || 0, status: "READING" }),
      });
      openInLibrary(updatedEntry);
    } catch (requestError) {
      setFeedback((current) => ({ ...current, [book.id]: requestError.message }));
    } finally {
      setAddingBook(null);
    }
  }

  function clearSearch() {
    setSearch("");
    setSubmittedSearch("");
    setSubmittedGenre("");
    setResults([]);
    setTotalBooks(0);
    setPage(1);
    setError("");
    setSort("relevance");
  }

  const typedGenre = normalizeCatalogMatch(genreQuery);
  const genres = typedGenre
    ? ALL_GENRES.filter((item) => normalizeCatalogMatch(`${item.name} ${item.blurb}`).includes(typedGenre))
    : showAllGenres ? ALL_GENRES : FEATURED_GENRES;
  const activeGenre = ALL_GENRES.find((item) => item.name === submittedGenre);
  const sortOptions = [
    ...(submittedSearch ? [["relevance", "Relevância"]] : []),
    ["popular", "Mais lidos"],
    ["rating", "Mais bem avaliados"],
  ];
  const ranked = sort !== "relevance";
  const searched = Boolean(submittedSearch || submittedGenre);

  return (
    <section id="library-content" className="cat" aria-labelledby="explore-title" aria-busy={loading}>
      <header className="cat-header">
        <p className="cat-eyebrow">Catálogo</p>
        <h1 id="explore-title">Encontre sua próxima leitura</h1>
        <p className="cat-lead">Busque por título, autor ou gênero. Clique em uma capa para ler o resumo e ver a nota do livro antes de começar.</p>
      </header>

      <form className="cat-search" onSubmit={submitSearch} aria-label="Buscar livros no catálogo">
        <label className="cat-search__field">
          <span className="cat-sr-only">{activeGenre ? `Buscar em ${activeGenre.name}` : "Obra ou autor"}</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
          {activeGenre && (
            <span className="cat-search__scope" style={{ "--tone": activeGenre.tone }}>
              em {activeGenre.name}
              <button type="button" aria-label={`Tirar o filtro ${activeGenre.name}`} onClick={() => chooseGenre(activeGenre.name)}>×</button>
            </span>
          )}
          <input
            value={search}
            onChange={(event) => { setSearch(event.target.value); setSuggestOpen(true); }}
            onFocus={() => setSuggestOpen(true)}
            onBlur={() => window.setTimeout(() => setSuggestOpen(false), 150)}
            onKeyDown={(event) => { if (event.key === "Escape") setSuggestOpen(false); }}
            placeholder={activeGenre ? `Título ou autor dentro de ${activeGenre.name}` : "Título ou autor"}
            aria-autocomplete="list"
            aria-controls="cat-suggest"
            aria-expanded={showSuggestions}
          />
        </label>
        {canScanIsbn && (
          <button type="button" className="cat-search__scan" onClick={() => setScanning(true)} aria-label="Ler código de barras do livro" title="Ler código de barras (ISBN)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7V5h3M17 5h3v2M20 17v2h-3M7 19H4v-2M7 9v6M10 9v6M13 9v6M16.5 9v6" /></svg>
          </button>
        )}
        {showSuggestions && (
          <ul id="cat-suggest" className="cat-suggest" role="listbox" aria-label="Sugestões">
            {suggestions.results.slice(0, 6).map((book) => (
              <li key={book.id} role="option" aria-selected="false">
                <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { setSuggestOpen(false); setSelected(book); }}>
                  <span className="cat-suggest__cover">{book.cover_url ? <img src={book.cover_url} alt="" /> : null}</span>
                  <span className="cat-suggest__text">
                    <strong>{book.title}</strong>
                    <small>{book.author}{book.publication_year ? ` · ${book.publication_year}` : ""}{shelfStatus(book) ? ` · ${statusLabel(shelfStatus(book))}` : ""}</small>
                  </span>
                </button>
              </li>
            ))}
            {suggestions.loading && !suggestions.results.length && <li className="cat-suggest__note">Buscando…</li>}
            {!suggestions.loading && !suggestions.results.length && <li className="cat-suggest__note">Nada com “{search.trim()}”. Tente outro título ou autor.</li>}
            {suggestions.results.length > 0 && <li className="cat-suggest__note">Enter mostra todos os resultados</li>}
          </ul>
        )}
        <Button type="submit" disabled={loading}>{loading ? "Buscando…" : "Buscar obras"}</Button>
      </form>

      <section className="cat-genres" aria-labelledby="explore-genres-title">
        <div className="cat-genres__head">
          <div>
            <h2 id="explore-genres-title">Explore por gênero</h2>
            <p>Escolha um gênero para ver as obras mais lidas dele. Toque de novo para tirar o filtro.</p>
          </div>
          <div className="cat-genres__tools">
            <label className="cat-genre-filter">
              <span className="cat-sr-only">Filtrar gêneros</span>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
              <input value={genreQuery} onChange={(event) => setGenreQuery(event.target.value)} placeholder="Filtrar gêneros" />
            </label>
            {!typedGenre && (
              <button type="button" className="cat-link" aria-expanded={showAllGenres} onClick={() => setShowAllGenres((visible) => !visible)}>
                {showAllGenres ? "Mostrar principais" : `Ver todos (${ALL_GENRES.length})`}
              </button>
            )}
          </div>
        </div>
        {genres.length ? (
          <ul className="cat-genres__grid">
            {genres.map((item, index) => (
              <li key={item.name} style={{ "--tone": item.tone, "--i": index }}>
                <button
                  type="button"
                  className={`cat-genre${submittedGenre === item.name ? " is-active" : ""}`}
                  aria-pressed={submittedGenre === item.name}
                  onClick={() => chooseGenre(item.name)}
                >
                  <GenreArtwork type={item.art} />
                  <span className="cat-genre__text">
                    <strong>{item.name}</strong>
                    <small>{item.blurb}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="cat-muted">Nenhum gênero com “{genreQuery}”. Tente buscar pelo nome na barra acima.</p>
        )}
      </section>

      <div className="cat-layout">
        <div className="cat-main">
          <div className="cat-results-head" ref={resultsRef}>
            <div>
              <h2>{activeGenre && !submittedSearch ? activeGenre.name : "Resultados"}</h2>
              {searched && (
                <p className="cat-filter">
                  {submittedSearch && <>Busca: <strong>{submittedSearch}</strong></>}
                  {submittedSearch && submittedGenre && " · "}
                  {submittedGenre && <>Gênero: <strong>{submittedGenre}</strong></>}
                  <button type="button" onClick={clearSearch} aria-label="Limpar a busca e os filtros">Limpar</button>
                </p>
              )}
            </div>
            {searched && !loading && (
              <span title={ranked && rankingBasis ? `Ordenadas por ${rankingBasis}. Usa dados acumulados dos catálogos, não tendências em tempo real.` : undefined}>
                {totalBooks} {totalBooks === 1 ? "obra" : "obras"}
              </span>
            )}
          </div>

          {searched && (
            <div className="cat-toolbar">
              <div className="cat-sort" role="radiogroup" aria-label="Ordenar obras">
                {sortOptions.map(([value, label]) => (
                  <button key={value} type="button" role="radio" aria-checked={sort === value} className={sort === value ? "is-on" : ""} onClick={() => changeSort(value)}>
                    {label}
                  </button>
                ))}
              </div>
              <label className="cat-toggle">
                <input type="checkbox" checked={onlyPortuguese} onChange={(event) => { setOnlyPortuguese(event.target.checked); setPage(1); }} />
                <span aria-hidden="true" />
                Com edição em português
              </label>
            </div>
          )}
          {error && <p className="cat-error" role="alert">{error}</p>}

          {loading ? (
            <ul className="cat-covers" aria-hidden="true">
              {Array.from({ length: 8 }, (_, index) => (
                <li key={index} className="cat-skeleton" style={{ "--i": index }}><span /><i /><i /></li>
              ))}
            </ul>
          ) : results.length ? (
            <>
              <ul className="cat-covers" aria-live="polite" aria-label="Obras encontradas">
                {results.map((book, index) => {
                  const status = shelfStatus(book);
                  const rating = Number(book.average_rating) || 0;
                  const rank = (page - 1) * 20 + index + 1;
                  return (
                    <li key={book.id} style={{ "--i": index }}>
                      <button
                        type="button"
                        className="cat-card"
                        aria-label={`${ranked ? `${rank}º. ` : ""}${book.title}, de ${book.author}${status ? `. Na sua estante: ${statusLabel(status)}` : ""}. Ver detalhes`}
                        aria-haspopup="dialog"
                        onClick={() => setSelected(book)}
                      >
                        <span className="cat-cover">
                          {book.cover_url && !failedCovers[book.id] ? (
                            <BookCover url={book.cover_url} loading="lazy" onFail={() => setFailedCovers((current) => ({ ...current, [book.id]: true }))} />
                          ) : null}
                          <span className="cat-cover__fallback" hidden={Boolean(book.cover_url) && !failedCovers[book.id]} aria-hidden="true">
                            <strong>{book.title}</strong>
                            <small>{book.author}</small>
                          </span>
                          {ranked && rank <= 99 && <span className="cat-card__rank" aria-hidden="true">{rank}</span>}
                          {status && <span className="cat-card__shelf" aria-hidden="true">{statusLabel(status)}</span>}
                        </span>
                        <span className="cat-card__info" aria-hidden="true">
                          <strong>{book.title}</strong>
                          <small>{book.author}</small>
                          <span className="cat-card__meta">
                            {rating > 0 && (
                              <span className="cat-card__rating">
                                <StarRating value={rating} />
                                {rating.toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}
                              </span>
                            )}
                            {book.publication_year && <span>{book.publication_year}</span>}
                            {book.total_pages && <span>{book.total_pages} p.</span>}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {(hasNext || hasPrevious) && (
                <nav className="cat-pager" aria-label="Páginas do catálogo">
                  <button type="button" className="cat-btn" disabled={!hasPrevious || loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>← Anterior</button>
                  <span>Página {page}</span>
                  <button type="button" className="cat-btn" disabled={!hasNext || loading} onClick={() => setPage((value) => value + 1)}>Próxima →</button>
                </nav>
              )}
            </>
          ) : (
            <div className="cat-state cat-state--empty" aria-live="polite">
              <h2>{searched ? "Nenhuma obra encontrada" : "Busque um livro"}</h2>
              {searched && <p>Experimente outro título, autor ou gênero.</p>}
            </div>
          )}

        </div>
      </div>
      {scanning && <IsbnScanner onFound={foundIsbn} onClose={closeScanner} />}
      {selected && (
        <BookPreviewDialog
          key={selected.id}
          book={selected}
          libraryEntry={libraryEntries.find((entry) => entry.book.id === selected.id)}
          added={Boolean(addedBooks[selected.id])}
          feedback={feedback[selected.id]}
          busyId={addingBook}
          onStart={startReading}
          onWish={addBook}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}
