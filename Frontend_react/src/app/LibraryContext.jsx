import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { fetchAllPages } from "@/lib/api";

// Lista da biblioteca pessoal, compartilhada entre as telas logadas.
// O livro aberto em 3D é estado da própria estante (Bookshelf).

const LibraryContext = createContext(null);

const withEntry = (list, entry) => [entry, ...list.filter((item) => item.id !== entry.id)];

export function LibraryProvider({ children }) {
  const [entries, setEntries] = useState([]);
  // Começa carregando: a primeira tela não pode dizer "estante vazia" antes de a lista chegar.
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    fetchAllPages("/library/", { signal: controller.signal })
      .then(setEntries)
      .catch((error) => {
        if (error.name !== "AbortError") setLoadError(error.message);
      })
      .finally(() => {
        // Uma busca cancelada (outra já começou) não encerra o carregamento da que está valendo.
        if (controller.signal.aborted) return;
        setLoading(false);
        setLoaded(true);
      });
    return () => controller.abort();
  }, [revision]);

  const reload = useCallback(() => setRevision((value) => value + 1), []);

  /** Livro recém-adicionado pelo catálogo: entra na lista e a biblioteca é recarregada. */
  const addEntry = useCallback(
    (entry) => {
      setEntries((current) => withEntry(current, entry));
      reload();
    },
    [reload],
  );

  /** Troca o livro na lista pela versão que o servidor devolveu. */
  const syncEntry = useCallback((updated) => {
    setEntries((current) => current.map((item) => (item.id === updated.id ? updated : item)));
  }, []);

  const removeEntry = useCallback((entryId) => {
    setEntries((current) => current.filter((item) => item.id !== entryId));
  }, []);

  const value = useMemo(
    () => ({ entries, loading, loaded, loadError, reload, addEntry, syncEntry, removeEntry }),
    [entries, loading, loaded, loadError, reload, addEntry, syncEntry, removeEntry],
  );
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary() {
  const context = useContext(LibraryContext);
  if (!context) throw new Error("useLibrary precisa estar dentro de <LibraryProvider>.");
  return context;
}
