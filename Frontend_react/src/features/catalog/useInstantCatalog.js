import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/api";

const EMPTY = { key: "", results: [], page: 0, hasNext: false, status: "idle", warning: "", error: "", rankingBasis: "" };

/**
 * Busca instantânea do catálogo (como a da Netflix): a cada pausa curta na digitação refaz a busca,
 * cancela a anterior e devolve os resultados; `loadMore` traz a próxima página e junta à lista.
 * Ativa com 2+ letras.
 */
export default function useInstantCatalog({ query, sort, portuguese, delay = 350 }) {
  const term = query.trim();
  const active = term.length >= 2;
  const key = active ? JSON.stringify([term.toLowerCase(), sort, portuguese]) : "";
  const [state, setState] = useState(EMPTY);
  const controllerRef = useRef(null);

  const fetchPage = useCallback(
    (page, signal) => {
      const params = new URLSearchParams({ page: String(page) });
      if (term) params.set("search", term);
      if (sort !== "relevance") params.set("sort", sort);
      if (portuguese) params.set("lang", "pt");
      return apiRequest(`/books/discover/?${params.toString()}`, { signal });
    },
    [term, sort, portuguese],
  );

  // Busca nova: espera a pausa na digitação e troca a lista inteira.
  useEffect(() => {
    controllerRef.current?.abort();
    if (!key) return undefined;
    const controller = new AbortController();
    controllerRef.current = controller;
    const timer = window.setTimeout(() => {
      fetchPage(1, controller.signal)
        .then((data) =>
          setState({
            key,
            results: data.results || [],
            page: 1,
            hasNext: Boolean(data.next),
            status: "ready",
            warning: data.warning || "",
            error: "",
            rankingBasis: data.ranking_basis || "",
          }),
        )
        .catch((error) => {
          if (error.name !== "AbortError") setState({ ...EMPTY, key, status: "error", error: error.message });
        });
    }, delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, delay, fetchPage]);

  const current = state.key === key;

  /** Próxima página, juntando à lista sem repetir obras. */
  const loadMore = useCallback(() => {
    if (!current || !state.hasNext || state.status !== "ready") return;
    const controller = new AbortController();
    controllerRef.current = controller;
    const nextPage = state.page + 1;
    setState((previous) => ({ ...previous, status: "more" }));
    fetchPage(nextPage, controller.signal)
      .then((data) =>
        setState((previous) => {
          if (previous.key !== key) return previous;
          const seen = new Set(previous.results.map((book) => book.id));
          const fresh = (data.results || []).filter((book) => !seen.has(book.id));
          return { ...previous, results: [...previous.results, ...fresh], page: nextPage, hasNext: Boolean(data.next) && fresh.length > 0, status: "ready" };
        }),
      )
      .catch((error) => {
        if (error.name !== "AbortError") setState((previous) => ({ ...previous, status: "ready", hasNext: false, warning: error.message }));
      });
  }, [current, state.hasNext, state.status, state.page, fetchPage, key]);

  return {
    active,
    results: current ? state.results : [],
    loading: active && (!current || state.status === "idle"),
    loadingMore: current && state.status === "more",
    hasNext: current && state.hasNext,
    warning: current ? state.warning : "",
    error: current ? state.error : "",
    rankingBasis: current ? state.rankingBasis : "",
    loadMore,
  };
}
