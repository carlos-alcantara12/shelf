import { useState } from "react";
import BookCover from "@/components/BookCover";
import "./book-art.css";

/** Duas cores sóbrias e estáveis para cada obra (o mesmo título sempre ganha a mesma capa). */
function palette(seed) {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  const hue = Math.abs(hash) % 360;
  return [`hsl(${hue} 32% 34%)`, `hsl(${(hue + 28) % 360} 38% 17%)`];
}

/** A cor principal da capa tipográfica em hexadecimal (o livro 3D precisa dela para a lombada e o miolo). */
export function artColor(book) {
  const hue = Number(palette(`${book.title}|${book.author}`)[0].match(/\d+/)[0]);
  const s = 0.32;
  const l = 0.34;
  const k = (n) => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const channel = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return `#${[0, 8, 4].map((n) => channel(n).toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Capa de obra com cara de livro: lombada, brilho e sombra; a imagem entra suave quando carrega.
 * Sem imagem (ou se ela falhar), vira uma capa tipográfica com as cores da obra, título e autor.
 */
export default function BookArt({ book, eager = false }) {
  const [state, setState] = useState(book.cover_url ? "loading" : "none");
  const [from, to] = palette(`${book.title}|${book.author}`);
  const showImage = Boolean(book.cover_url) && state !== "failed";
  const author = String(book.author || "").split(",")[0];

  return (
    <span className={`book-art is-${state}`} style={{ "--art-a": from, "--art-b": to }}>
      {showImage && (
        <BookCover
          url={book.cover_url}
          loading={eager ? "eager" : "lazy"}
          onLoad={(event) => setState(event.currentTarget.naturalWidth > 8 ? "loaded" : "failed")}
          onFail={() => setState("failed")}
        />
      )}
      {!showImage && (
        <span className="book-art__type" aria-hidden="true">
          <small>{author}</small>
          <i />
          <strong>{book.title}</strong>
          <em>Shelf</em>
        </span>
      )}
    </span>
  );
}
