import { useId, useState } from "react";
import "./add-to-shelf.css";

const STATUSES = [
  { value: "WANT_TO_READ", label: "Quero ler" },
  { value: "READING", label: "Lendo" },
  { value: "READ", label: "Lido" },
];

/**
 * Pôr na estante já com contexto: a situação, a página em que a pessoa está e o total de páginas da
 * edição que ela tem (que pode diferir do catálogo). Chama `onAdd({ status, pages_read, page_count, baseline })`.
 */
export default function AddToShelf({ book, busy, onAdd, children }) {
  const id = useId();
  const catalogTotal = Number(book.total_pages) || 0;
  const [status, setStatus] = useState("WANT_TO_READ");
  const [page, setPage] = useState("");
  const [total, setTotal] = useState(catalogTotal ? String(catalogTotal) : "");
  const [error, setError] = useState("");

  function submit(event) {
    event.preventDefault();
    const pages = total.trim() === "" ? null : Number.parseInt(total, 10);
    const current = page.trim() === "" ? 0 : Number.parseInt(page, 10);
    if (pages !== null && (!Number.isFinite(pages) || pages < 1 || pages > 20000)) {
      setError("Use um total de 1 a 20.000 páginas.");
      return;
    }
    if (status === "READ" && !pages) {
      setError("Informe quantas páginas tem a sua edição.");
      return;
    }
    if (status === "READING" && (!Number.isFinite(current) || current < 0 || (pages && current > pages))) {
      setError(pages ? `Use uma página de 0 a ${pages.toLocaleString("pt-BR")}.` : "Use uma página a partir de 0.");
      return;
    }
    setError("");
    // `page_count` vai sempre que conhecido; quem adiciona descarta se for igual ao do catálogo.
    const body = { status };
    if (pages) body.page_count = pages;
    if (status === "READING" && current > 0) {
      body.pages_read = current;
      body.baseline = true; // a página em que já estava não é leitura desta semana
    }
    if (status === "READ") {
      body.pages_read = pages;
      body.baseline = true;
    }
    onAdd(body);
  }

  return (
    <form className="ats" onSubmit={submit} aria-label={`Pôr ${book.title} na estante`}>
      <div className="ats-status" role="radiogroup" aria-label="Situação do livro">
        {STATUSES.map((item) => (
          <button key={item.value} type="button" role="radio" aria-checked={status === item.value} className={status === item.value ? "is-on" : ""} onClick={() => setStatus(item.value)}>
            {item.label}
          </button>
        ))}
      </div>
      <p className="ats-line">
        {status === "READING" && (
          <>
            <label htmlFor={`${id}-page`}>Estou na página</label>
            <input id={`${id}-page`} type="number" inputMode="numeric" min={0} max={Number(total) || undefined} placeholder="0" value={page} onChange={(event) => setPage(event.target.value)} />
            <label htmlFor={`${id}-total`}>de</label>
          </>
        )}
        {status !== "READING" && <label htmlFor={`${id}-total`}>Minha edição tem</label>}
        <input id={`${id}-total`} type="number" inputMode="numeric" min={1} max={20000} placeholder="?" value={total} onChange={(event) => setTotal(event.target.value)} />
        <span>páginas</span>
      </p>
      {error && <p className="fb-error" role="alert">{error}</p>}
      <div className="ats-buttons">
        <button type="submit" className="fb-btn fb-btn--primary" disabled={busy}>{busy ? "Adicionando…" : "+ Pôr na estante"}</button>
        {children}
      </div>
    </form>
  );
}
