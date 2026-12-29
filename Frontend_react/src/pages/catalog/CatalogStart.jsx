import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useLibrary } from "@/app/LibraryContext";
import BookArt from "@/features/catalog/BookArt";
import { apiRequest } from "@/lib/api";
import useProfileRecommendations from "@/lib/useProfileRecommendations";
import Recommendations from "@/pages/diagnostic/Recommendations";
import "@/pages/diagnostic/diagnostic.css";

// Autores de gêneros diferentes, para quem abre o catálogo sem saber o que buscar.
// Cada um num tom da estante, como lombadas de gêneros diferentes lado a lado.
const STARTERS = [
  { name: "Machado de Assis", genre: "Clássico brasileiro", tone: "terracotta" },
  { name: "Clarice Lispector", genre: "Introspecção", tone: "plum" },
  { name: "Agatha Christie", genre: "Mistério", tone: "wine" },
  { name: "J.R.R. Tolkien", genre: "Fantasia", tone: "moss" },
  { name: "Jane Austen", genre: "Romance de época", tone: "saffron" },
  { name: "Stephen King", genre: "Terror", tone: "wine" },
  { name: "Yuval Noah Harari", genre: "Não ficção", tone: "saffron" },
  { name: "Isaac Asimov", genre: "Ficção científica", tone: "moss" },
];

const readersLabel = (count) => `${count.toLocaleString("pt-BR")} ${count === 1 ? "leitor" : "leitores"}`;

/** Mais lidos no Shelf (com destaques quando ainda há poucos leitores); cada capa abre o livro em 3D. */
function PopularBooks({ onOpen, viewingId }) {
  const [books, setBooks] = useState([]);

  useEffect(() => {
    let active = true;
    apiRequest("/books/popular/")
      .then((data) => active && setBooks(data.results || []))
      .catch(() => active && setBooks([]));
    return () => {
      active = false;
    };
  }, []);

  if (!books.length) return null;
  const ranked = books.some((book) => book.readers);
  return (
    <section className="cat-start__popular" aria-labelledby="cat-popular-title">
      <h2 id="cat-popular-title" className="cat-results__title">{ranked ? "Mais lidos no Shelf" : "Em destaque no Shelf"}</h2>
      <ul className="cat-grid">
        {books.map((book, index) => (
          <li key={book.id} data-book-id={book.id} className={`cat-tile${viewingId === book.id ? " is-lifted" : ""}`} style={{ "--i": index }}>
            <button
              type="button"
              className="cat-tile__card"
              aria-label={`${book.title}, de ${book.author}${book.readers ? `. ${readersLabel(book.readers)} no Shelf` : ""}. Ver o livro`}
              onClick={() => onOpen(book)}
            >
              <BookArt book={book} eager={index < 6} />
            </button>
            <p className="cat-tile__caption" aria-hidden="true">
              <strong>{book.title}</strong>
              <small>{book.readers ? readersLabel(book.readers) : String(book.author || "").split(",")[0]}</small>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** O que o catálogo mostra antes de qualquer busca: atalhos, os mais lidos e, com perfil, os livros indicados pelo teste. */
export default function CatalogStart({ onSearch, onOpen, viewingId }) {
  const { reload } = useLibrary();
  const { profile, books, archetype } = useProfileRecommendations();

  return (
    <div className="cat-start">
      <nav className="cat-related cat-start__starters" aria-label="Buscas para começar">
        <span>Comece por:</span>
        <ul>
          {STARTERS.map(({ name, genre, tone }, index) => (
            <li key={name} style={{ "--i": index }}>
              <button type="button" className={`cat-starter cat-starter--${tone}`} onClick={() => onSearch(name)} aria-label={`Buscar ${name}, ${genre}`}>
                <span className="cat-starter__initial" aria-hidden="true">{name.slice(0, 1)}</span>
                <small>{genre}</small>
                <strong>{name}</strong>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <PopularBooks onOpen={onOpen} viewingId={viewingId} />
      {profile.status === "ready" && archetype ? (
        <Recommendations archetype={archetype} state={books.state} items={books.items} onSaved={reload} />
      ) : profile.status === "none" && (
        <div className="cat-start__invite">
          <p className="cat-start__invite-kicker">Teste de perfil · 3 min</p>
          <p className="cat-start__invite-title">Não sabe o que ler?</p>
          <p>O teste de perfil de leitor leva 3 minutos e indica livros pelo seu ritmo, foco e tom.</p>
          <Link className="ds-button ds-button--primary ds-button--md" to="/diagnostico">Fazer o teste</Link>
        </div>
      )}
    </div>
  );
}
