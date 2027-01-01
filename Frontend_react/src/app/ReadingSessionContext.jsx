import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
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
  const { notify, dismiss } = useToast();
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

  // Relógio compartilhado: só bate enquanto há uma sessão andando (pausada, o tempo fica parado).
  const paused = Boolean(session?.paused_at);
  useEffect(() => {
    if (!session || paused) return undefined;
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [session, paused]);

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

  // Aviso de meta batida, agendado para o fim exato do tempo escolhido (as pausas empurram o fim). Fica na tela até
  // a pessoa escolher: encerrar a sessão ali mesmo ou continuar lendo.
  const goalToast = useRef(null);
  const bookTitle = entries.find((entry) => entry.book.id === session?.book)?.book.title;
  useEffect(() => {
    if (!session?.target_minutes || session.paused_at || wasNotified(session.id)) return undefined;
    const endsAt = new Date(session.started_at).getTime() + ((session.paused_seconds || 0) + session.target_minutes * 60) * 1000;
    const timer = window.setTimeout(() => {
      markNotified(session.id);
      goalToast.current = notify({
        tone: "celebrate",
        eyebrow: "Meta batida",
        title: "Parabéns, você chegou lá!",
        highlight: `${session.target_minutes} min de leitura`,
        description: bookTitle ? `em ${bookTitle}.` : "nesta sessão.",
        duration: null,
        actions: [
          {
            label: "Encerrar sessão",
            onClick: () => stop().catch(() => notify({ title: "Não deu para encerrar agora", description: "Tente de novo pelo botão Encerrar.", sound: false })),
          },
          { label: "Continuar lendo" },
        ],
      });
    }, Math.max(0, endsAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [session, bookTitle, notify, stop]);

  // Sessão encerrada ou descartada por outro caminho: o aviso de meta (com o botão Encerrar) sai da tela.
  useEffect(() => {
    if (session || !goalToast.current) return;
    dismiss(goalToast.current);
    goalToast.current = null;
  }, [session, dismiss]);

  // Descartar: a sessão (aberta, ou recém-encerrada e sem página registrada) some e o tempo não conta.
  const discard = useCallback(async (id) => {
    await apiRequest(`/reading-sessions/${id}/`, { method: "DELETE" });
    setSession((current) => (current?.id === id ? null : current));
    setReview((current) => (current?.id === id ? null : current));
  }, []);

  // Pausar e retomar sem encerrar: o tempo parado fica fora da leitura.
  const pause = useCallback(async () => {
    const data = await apiRequest("/reading-sessions/pause/", { method: "POST" });
    setSession(data.active);
    setNow(Date.now());
  }, []);
  const resume = useCallback(async () => {
    const data = await apiRequest("/reading-sessions/resume/", { method: "POST" });
    setSession(data.active);
    setNow(Date.now());
  }, []);

  // Telas que já mostram o relógio grande (o livro aberto) escondem o mini cronômetro.
  const [bigClocks, setBigClocks] = useState(0);
  const showBigClock = useCallback(() => {
    setBigClocks((count) => count + 1);
    return () => setBigClocks((count) => count - 1);
  }, []);

  let elapsed = 0;
  if (session) {
    const until = session.paused_at ? new Date(session.paused_at).getTime() : now;
    elapsed = Math.max(0, Math.floor((until - new Date(session.started_at).getTime()) / 1000) - (session.paused_seconds || 0));
  }
  const value = useMemo(
    () => ({ session, loaded, elapsed, paused, start, stop, pause, resume, discard, refresh, review, closeReview, bigClockShown: bigClocks > 0, showBigClock }),
    [session, loaded, elapsed, paused, start, stop, pause, resume, discard, refresh, review, closeReview, bigClocks, showBigClock],
  );

  return <ReadingSessionContext.Provider value={value}>{children}</ReadingSessionContext.Provider>;
}

export function useReadingSession() {
  const context = useContext(ReadingSessionContext);
  if (!context) throw new Error("useReadingSession precisa estar dentro de ReadingSessionProvider.");
  return context;
}
