import { apiRequest } from "@/lib/api";
import { externalBookImportPayload, normalizeCatalogMatch } from "@/lib/books";

/**
 * Põe uma obra do catálogo na biblioteca e devolve a entrada criada (ou a que já existia).
 * Obras de fontes externas são importadas antes. Com status "READING", uma entrada que estava
 * em "Quero ler" passa a "Lendo".
 */
export async function addBookToLibrary(book, status = "WANT_TO_READ") {
  const catalogBook = book.is_external
    ? await apiRequest("/books/import/", { method: "POST", body: JSON.stringify(externalBookImportPayload(book)) })
    : book;
  try {
    return await apiRequest("/library/", {
      method: "POST",
      body: JSON.stringify({ book_id: catalogBook.id, status, ...(status === "READ" ? { pages_read: book.total_pages } : {}) }),
    });
  } catch (error) {
    if (!/já est[aá] na sua biblioteca/i.test(String(error.message))) throw error;
    const data = await apiRequest(`/library/?search=${encodeURIComponent(book.title)}&page=1`);
    const existing = (data.results || []).find((entry) => (
      normalizeCatalogMatch(entry.book.title) === normalizeCatalogMatch(book.title)
      && normalizeCatalogMatch(entry.book.author) === normalizeCatalogMatch(book.author)
    ));
    if (!existing) throw error;
    if (status === "READING" && existing.status === "WANT_TO_READ") {
      return apiRequest(`/library/${existing.id}/`, {
        method: "PATCH",
        body: JSON.stringify({ pages_read: existing.pages_read || 0, status: "READING" }),
      });
    }
    return existing;
  }
}
