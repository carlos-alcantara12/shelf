import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/api";
import { useLibrary } from "./LibraryContext";
import { useToast } from "./ToastContext";

/*
 * Sessão de leitura ativa, única para o app logado: o painel do livro, a vista em 3D e o aviso de meta
 * batida leem a mesma fonte, então iniciar num lugar aparece no outro. Quando a sessão tem tempo definido,
 * agenda a notificação "meta batida" para o instante exato em que o tempo termina — mesmo que a pessoa
 * tenha fechado o livro ou mudado de tela.
 */

const ReadingSessionContext = createContext(null);
const NOTIFIED_KEY = "shelf:goal-notified";
// Igual ao backend: sessões mais curtas não contam como leitura (cliques por engano).
const MIN_SESSION_SECONDS = 30;

/** Sessões já comemoradas (para não repetir o aviso ao recarregar a página). */
function wasNotified(id) {
  try {
    return window.localStorage.getItem(NOTIFIED_KEY) === String(id);
  } catch {
    return false;
  }
}
function markNotified(id) {
  try {
    window.localStorage.setItem(NOTIFIED_KEY, String(id));
  } catch {
    // Sem armazenamento, o aviso só pode se repetir se a página for recarregada.
  }
}

export function ReadingSessionProvider({ children }) {
  const { entries } = useLibrary();
  const { notify } = useToast();
  const [session, setSession] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(
    () =>
      apiRequest("/reading-sessions/")
        .then((data) => setSession(data.active))
        .catch(() => {})
        .finally(() => setLoaded(true)),
    [],
  );

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Relógio compartilhado: só bate enquanto há uma sessão.
  useEffect(() => {
    if (!session) return undefined;
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [session]);

  // Aviso de meta batida, agendado para o fim exato do tempo escolhido.
  const bookTitle = entries.find((entry) => entry.book.id === session?.book)?.book.title;
  useEffect(() => {
    if (!session?.target_minutes || wasNotified(session.id)) return undefined;
    const endsAt = new Date(session.started_at).getTime() + session.target_minutes * 60_000;
    const timer = window.setTimeout(() => {
      markNotified(session.id);
      notify({
        tone: "celebrate",
        title: "Parabéns, você bateu sua meta!",
        description: `${session.target_minutes} min de leitura${bookTitle ? ` em ${bookTitle}` : ""}. Continue se quiser ou encerre a sessão.`,
        duration: 10000,
      });
    }, Math.max(0, endsAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [session, bookTitle, notify]);

  const start = useCallback(async (payload) => {
    const data = await apiRequest("/reading-sessions/start/", { method: "POST", body: JSON.stringify(payload) });
    setSession(data.active);
    setNow(Date.now());
    return data.active;
  }, []);

  // Sessão recém-encerrada com livro: abre o resumo (página em que parou), de qualquer tela que a encerrou.
  const [review, setReview] = useState(null);
  const stop = useCallback(async () => {
    const data = await apiRequest("/reading-sessions/stop/", { method: "POST" });
    setSession(null);
    if (data.session.book && data.session.duration_seconds >= MIN_SESSION_SECONDS) setReview(data.session);
    return data.session;
  }, []);
  const closeReview = useCallback(() => setReview(null), []);

  const elapsed = session ? Math.max(0, Math.floor((now - new Date(session.started_at).getTime()) / 1000)) : 0;
  const value = useMemo(
    () => ({ session, loaded, elapsed, start, stop, refresh, review, closeReview }),
    [session, loaded, elapsed, start, stop, refresh, review, closeReview],
  );

  return <ReadingSessionContext.Provider value={value}>{children}</ReadingSessionContext.Provider>;
}

export function useReadingSession() {
  const context = useContext(ReadingSessionContext);
  if (!context) throw new Error("useReadingSession precisa estar dentro de ReadingSessionProvider.");
  return context;
}
