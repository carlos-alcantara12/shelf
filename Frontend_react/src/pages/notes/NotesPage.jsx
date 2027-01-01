import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLibrary } from "@/app/LibraryContext";
import { useToast } from "@/app/ToastContext";
import NoteField from "@/features/notes/NoteField";
import { apiRequest } from "@/lib/api";
import "./notes-page.css";

// Tipo da anotação: a ideia é o texto puro; citação, verso e palavra (do dicionário ou da tradução) ganham marca e rótulo.
const KIND_CLASS = { QUOTE: "is-quote", VERSE: "is-verse", WORD: "is-word" };
const KIND_LABEL = { IDEA: "Ideia", QUOTE: "Citação", VERSE: "Verso", WORD: "Palavra" };
const dateText = (value) => new Date(value).toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" });

function NewNote({ books, onCreated }) {
  const [book, setBook] = useState("");
  const [page, setPage] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    if (!book || !text.trim()) {
      setError(!book ? "Escolha o livro." : "Escreva o que ficou.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const pageNumber = Number.parseInt(page, 10);
      const created = await apiRequest("/reading-notes/", {
        method: "POST",
        body: JSON.stringify({ book: Number(book), text, ...(Number.isFinite(pageNumber) ? { page: pageNumber } : {}) }),
      });
      setText("");
      setPage("");
      onCreated(created);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="np-new" onSubmit={submit}>
      <div className="np-new__row">
        <label>
          <span>Livro</span>
          <select value={book} onChange={(event) => setBook(event.target.value)}>
            <option value="">Escolha…</option>
            {books.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <label className="np-new__page">
          <span>Página</span>
          <input type="number" inputMode="numeric" min="0" value={page} onChange={(event) => setPage(event.target.value)} placeholder="opcional" />
        </label>
      </div>
      <NoteField value={text} onChange={setText} label="Anotação" />
      <div className="np-new__actions">
        {error && <p className="np-error" role="alert">{error}</p>}
        <button type="submit" className="prog-solid" disabled={saving}>{saving ? "Salvando…" : "Guardar anotação"}</button>
      </div>
    </form>
  );
}

/**
 * Tudo o que ficou das leituras: busca no texto, no título e no autor; filtro por livro e favoritas.
 * Cada anotação lembra a página em que surgiu.
 */
export default function NotesPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const { entries } = useLibrary();
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [book, setBook] = useState("");
  const [favorites, setFavorites] = useState(false);
  const [writing, setWriting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const books = useMemo(
    () => (entries || []).map((entry) => entry.book).sort((a, b) => a.title.localeCompare(b.title, "pt-BR")),
    [entries],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ page: "1" });
      if (search.trim()) params.set("search", search.trim());
      if (book) params.set("book", book);
      if (favorites) params.set("favorite", "1");
      setLoading(true);
      apiRequest(`/reading-notes/?${params}`, { signal: controller.signal })
        .then((data) => {
          setNotes(data.results || data);
          setError("");
        })
        .catch((loadError) => {
          if (loadError.name !== "AbortError") setError(loadError.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, search ? 300 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [search, book, favorites, reloadKey]);

  async function toggleFavorite(note) {
    const updated = await apiRequest(`/reading-notes/${note.id}/`, { method: "PATCH", body: JSON.stringify({ favorite: !note.favorite }) });
    setNotes((current) => (favorites && !updated.favorite ? current.filter((item) => item.id !== note.id) : current.map((item) => (item.id === note.id ? updated : item))));
  }

  async function remove(note) {
    await apiRequest(`/reading-notes/${note.id}/`, { method: "DELETE" });
    setNotes((current) => current.filter((item) => item.id !== note.id));
    notify({ title: "Anotação apagada", description: `De ${note.book_title}${note.page ? `, pág. ${note.page}` : ""}.` });
  }

  const filtering = Boolean(search.trim() || book || favorites);

  return (
    <section id="library-content" className="np" aria-labelledby="notes-title" aria-busy={loading}>
      <header className="np-header">
        <div>
          <p className="prog-eyebrow">O que ficou</p>
          <h1 id="notes-title">Anotações</h1>
        </div>
        {books.length > 0 && (
          <button type="button" className={writing ? "prog-ghost" : "prog-solid"} onClick={() => setWriting((value) => !value)} aria-expanded={writing}>
            {writing ? "Fechar" : "+ Nova anotação"}
          </button>
        )}
      </header>

      {writing && (
        <NewNote
          books={books}
          onCreated={() => {
            setWriting(false);
            setReloadKey((value) => value + 1);
            notify({ title: "Anotação guardada" });
          }}
        />
      )}

      <div className="np-filters">
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar no texto, título ou autor" aria-label="Buscar anotações" />
        <select value={book} onChange={(event) => setBook(event.target.value)} aria-label="Filtrar por livro">
          <option value="">Todos os livros</option>
          {books.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
        <button type="button" className={`np-chip${favorites ? " is-on" : ""}`} aria-pressed={favorites} onClick={() => setFavorites((value) => !value)}>★ Favoritas</button>
      </div>

      {error && <p className="np-error" role="alert">{error}</p>}

      {!loading && !notes.length && !error && (
        <div className="np-empty">
          {filtering ? (
            <p>Nenhuma anotação com esses filtros.</p>
          ) : (
            <>
              <strong>Nada anotado ainda</strong>
              <p>Durante a leitura, toque em “Anotar” ou “Falar uma ideia”; ao registrar páginas, abra “+ Dia, tempo e anotação”. A ideia, citação ou verso aparece aqui, com o livro e a página.</p>
              <button type="button" className="prog-ghost" onClick={() => navigate("/progresso")}>Ir para o progresso</button>
            </>
          )}
        </div>
      )}

      <ul className="np-list">
        {notes.map((note) => (
          <li key={note.id} className={`np-card np-card--${(note.kind || "IDEA").toLowerCase()}`}>
            <span className="np-card__cover" aria-hidden="true">{note.book_cover ? <img src={note.book_cover} alt="" /> : null}</span>
            <div className="np-card__body">
              <blockquote className={KIND_CLASS[note.kind]}>{note.kind === "QUOTE" ? `“${note.text}”` : note.text}</blockquote>
              <p className="np-card__meta">
                {KIND_LABEL[note.kind] && <span className="np-card__kind">{KIND_LABEL[note.kind]}</span>}
                <strong>{note.book_title}</strong>
                {note.page ? ` · pág. ${note.page}` : ""} · {dateText(note.created_at)}
              </p>
            </div>
            <div className="np-card__actions">
              <button type="button" className={`np-icon${note.favorite ? " is-on" : ""}`} aria-pressed={note.favorite} aria-label={note.favorite ? "Tirar das favoritas" : "Marcar como favorita"} onClick={() => toggleFavorite(note).catch((err) => setError(err.message))}>★</button>
              <button type="button" className="np-icon" aria-label="Apagar anotação" onClick={() => remove(note).catch((err) => setError(err.message))}>×</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
