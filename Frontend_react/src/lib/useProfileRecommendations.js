import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";
import { fetchRecommendations } from "@/lib/diagnostic";

/**
 * Perfil de leitor salvo e os livros indicados para ele.
 * `status`: "loading" | "none" (sem perfil) | "ready" | "error". Com `enabled` falso, não busca nada.
 */
export default function useProfileRecommendations(enabled = true) {
  const [profile, setProfile] = useState({ status: enabled ? "loading" : "none", data: null });
  const [books, setBooks] = useState({ state: "idle", items: [] });

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    apiRequest("/diagnostic/profile/")
      .then((data) => active && setProfile({ status: "ready", data }))
      .catch((error) => active && setProfile({ status: error.status === 404 ? "none" : "error", data: null }));
    return () => {
      active = false;
    };
  }, [enabled]);

  const answersKey = profile.data ? JSON.stringify(profile.data.answers) : "";
  useEffect(() => {
    if (!answersKey) return undefined;
    const controller = new AbortController();
    setBooks({ state: "loading", items: [] });
    fetchRecommendations({ answers: JSON.parse(answersKey) }, controller.signal)
      .then((data) => setBooks({ state: "ready", items: data.items }))
      .catch((error) => {
        if (error.name !== "AbortError") setBooks({ state: "error", items: [] });
      });
    return () => controller.abort();
  }, [answersKey]);

  return { profile, books, archetype: profile.data?.result?.archetype ?? null };
}
