import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useLibrary } from "@/app/LibraryContext";
import { useToast } from "@/app/ToastContext";
import { apiRequest } from "@/lib/api";
import { detailsBody } from "./PageLogForm";
import { announceFinished } from "./FinishBook";

const pages = (value) => `${Number(value).toLocaleString("pt-BR")} ${value === 1 ? "página" : "páginas"}`;

/**
 * Registro de páginas, igual em qualquer tela: salva, atualiza a biblioteca e confirma o que entrou,
 * com o atalho "Ver no progresso" (fecha o ciclo "li X páginas → vejo no progresso").
 * O backend passa a acompanhar no progresso o livro que recebe páginas e desconta correções para baixo.
 */
export default function useLogPages() {
  const { notify } = useToast();
  const { syncEntry } = useLibrary();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  /** Confirma uma mudança já salva. `before` e `after` têm pages_read e status; `book` tem title e total_pages. */
  const announce = useCallback(
    (book, before, after, { onOpenProgress } = {}) => {
      const delta = after.pages_read - before.pages_read;
      const finished = after.status === "READ" && before.status !== "READ";
      if (!delta && !finished) return;
      const total = book.total_pages;
      const where = total ? `pág. ${after.pages_read} de ${total} (${Math.round((after.pages_read / total) * 100)}%)` : `pág. ${after.pages_read}`;
      notify({
        tone: finished ? "celebrate" : "success",
        title: finished ? `Você terminou ${book.title}!` : delta > 0 ? `+${pages(delta)} em ${book.title}` : "Página corrigida",
        description: finished
          ? "O livro entrou na sua meta do ano."
          : delta > 0
            ? `Agora na ${where}. Já conta no seu progresso da semana.`
            : `Voltou para a ${where}; o progresso desconta a diferença.`,
        action: pathname === "/progresso" ? null : {
          label: "Ver no progresso",
          onClick: () => {
            onOpenProgress?.();
            navigate("/progresso");
          },
        },
      });
    },
    [navigate, notify, pathname],
  );

  /**
   * Salva a página em que a pessoa parou. Chegar à última página conclui o livro.
   * Com `baseline`, a página é onde a pessoa já estava ao começar a usar o Shelf ("Já comecei"):
   * marca o ponto de partida e não conta como leitura do período.
   */
  const logPages = useCallback(
    async (entry, page, options = {}) => {
      const total = entry.book.total_pages;
      const body = { ...(total && page === total ? { pages_read: page, status: "READ" } : { pages_read: page }), ...detailsBody(options.details) };
      if (options.baseline) {
        body.baseline = true;
        if (body.status !== "READ" && entry.status === "WANT_TO_READ") body.status = "READING";
      }
      const updated = await apiRequest(`/library/${entry.id}/`, { method: "PATCH", body: JSON.stringify(body) });
      syncEntry(updated);
      if (updated.status === "READ" && entry.status !== "READ") announceFinished(entry.id);
      if (options.baseline && updated.status !== "READ") {
        notify({
          title: `${entry.book.title} entrou nas suas leituras`,
          description: `Começando da pág. ${page}${total ? ` de ${total}` : ""}. O que você ler daqui em diante conta no progresso.`,
        });
      } else {
        announce(entry.book, entry, updated, options);
      }
      return updated;
    },
    [announce, notify, syncEntry],
  );

  return { logPages, announce };
}
