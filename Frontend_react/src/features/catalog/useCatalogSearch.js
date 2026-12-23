import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";

/**
 * Busca no catálogo enquanto a pessoa digita: espera uma pausa curta, cancela a busca anterior
 * e devolve os resultados (os do catálogo local vêm antes, e títulos que batem com o termo primeiro).
 */
export default function useCatalogSearch(query, { minLength = 2, delay = 400 } = {}) {
  const term = query.trim();
  const active = term.length >= minLength;
  const [state, setState] = useState({ term: "", results: [], error: "" });

  useEffect(() => {
    if (!active) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      apiRequest(`/books/discover/?search=${encodeURIComponent(term)}&page=1`, { signal: controller.signal })
        .then((data) => setState({ term, results: data.results || [], error: data.warning || "" }))
        .catch((error) => {
          if (error.name !== "AbortError") setState({ term, results: [], error: error.message });
        });
    }, delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [active, term, delay]);

  const current = active && state.term === term;
  return {
    results: current ? state.results : [],
    error: current ? state.error : "",
    loading: active && !current,
  };
}
