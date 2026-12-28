import { useCallback } from "react";
import { useLibrary } from "@/app/LibraryContext";
import { useToast } from "@/app/ToastContext";
import { apiRequest } from "@/lib/api";

const MESSAGES = {
  PAUSED: (title) => ({ title: `${title} está pausado`, description: "Ele fica na estante com a marca de pausa. Retome quando quiser." }),
  ABANDONED: (title) => ({ title: `${title} foi deixado de lado`, description: "A leitura fica no histórico com as páginas que você leu." }),
  READING: (title) => ({ title: `De volta a ${title}`, description: "A leitura continua de onde parou." }),
};

/** Mudanças de situação de um livro da estante: pausar, retomar, abandonar e ler de novo. */
export default function useEntryActions() {
  const { syncEntry } = useLibrary();
  const { notify } = useToast();

  const setStatus = useCallback(
    async (entry, status) => {
      const updated = await apiRequest(`/library/${entry.id}/`, { method: "PATCH", body: JSON.stringify({ status }) });
      syncEntry(updated);
      notify({ tone: "success", ...MESSAGES[status](entry.book.title) });
      return updated;
    },
    [notify, syncEntry],
  );

  const reread = useCallback(
    async (entry) => {
      const updated = await apiRequest(`/library/${entry.id}/reread/`, { method: "POST" });
      syncEntry(updated);
      notify({
        tone: "success",
        title: `Nova leitura de ${entry.book.title}`,
        description: "A leitura anterior continua no histórico, com datas e nota.",
      });
      return updated;
    },
    [notify, syncEntry],
  );

  return { setStatus, reread };
}
