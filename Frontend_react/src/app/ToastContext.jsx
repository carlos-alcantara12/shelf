import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./toast.css";

/*
 * Notificações no canto superior direito ("toasts").
 * Acessibilidade (Sara Soueidan, Stefan Judis, guia do Home Office): o texto é anunciado por uma região
 * `role="status"` (educada) que já existe na página; os botões ficam fora dela; o foco não é roubado;
 * o tempo de exibição pausa com o mouse ou o foco sobre a notificação.
 */

const ToastContext = createContext(null);
const DEFAULT_DURATION = 8000;
let nextId = 1;

function Toast({ toast, onDismiss }) {
  const [paused, setPaused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const remainingRef = useRef(toast.duration);
  const startedRef = useRef(0);

  const close = useCallback(() => {
    setLeaving(true);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => onDismiss(toast.id), reduced ? 0 : 280);
  }, [onDismiss, toast.id]);

  // Contagem do tempo de exibição, que para enquanto a pessoa interage com a notificação.
  useEffect(() => {
    if (paused || leaving) return undefined;
    startedRef.current = Date.now();
    const timer = window.setTimeout(close, remainingRef.current);
    return () => {
      window.clearTimeout(timer);
      remainingRef.current -= Date.now() - startedRef.current;
    };
  }, [paused, leaving, close]);

  return (
    <li
      className={`toast toast--${toast.tone}${leaving ? " is-leaving" : ""}${paused ? " is-paused" : ""}`}
      style={{ "--toast-duration": `${toast.duration}ms` }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {toast.tone === "celebrate" && (
        <span className="toast__confetti" aria-hidden="true">
          {Array.from({ length: 10 }, (_, index) => <i key={index} style={{ "--k": index }} />)}
        </span>
      )}
      <span className="toast__icon" aria-hidden="true">
        {toast.tone === "celebrate" ? (
          <svg viewBox="0 0 24 24"><path d="M7 4h10v3a5 5 0 0 1-10 0z" /><path d="M7 5H4.5v1.5A3.5 3.5 0 0 0 8 10M17 5h2.5v1.5A3.5 3.5 0 0 1 16 10M12 12v4M8.5 20h7M9.5 16h5v4h-5z" /></svg>
        ) : (
          <svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
        )}
      </span>
      <div className="toast__body" aria-hidden="true">
        <strong>{toast.title}</strong>
        {toast.description && <p>{toast.description}</p>}
      </div>
      {toast.action && (
        <button
          type="button"
          className="toast__action"
          onClick={() => {
            toast.action.onClick();
            close();
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" className="toast__close" aria-label="Fechar notificação" onClick={close}>×</button>
      <span className="toast__timer" aria-hidden="true" />
    </li>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [announcement, setAnnouncement] = useState("");

  const dismiss = useCallback((id) => setToasts((current) => current.filter((toast) => toast.id !== id)), []);

  /** `action` opcional: { label, onClick }, um botão que leva ao próximo passo (ex.: ver no progresso). */
  const notify = useCallback(({ title, description = "", tone = "success", duration = DEFAULT_DURATION, action = null }) => {
    const toast = { id: nextId++, title, description, tone, duration, action };
    setToasts((current) => [...current.slice(-2), toast]); // no máximo 3 na tela
    // Limpa antes de escrever: leitores de tela anunciam a mudança mesmo com textos iguais.
    setAnnouncement("");
    window.setTimeout(() => setAnnouncement(`${title}${/[.!?]$/.test(title) ? "" : "."} ${description}`.trim()), 60);
    return toast.id;
  }, []);

  const value = useMemo(() => ({ notify, dismiss }), [notify, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <>
          <div className="toast-sr" role="status" aria-live="polite" aria-atomic="true">{announcement}</div>
          <section className="toast-region" aria-label="Notificações">
            <ol>
              {toasts.map((toast) => <Toast key={toast.id} toast={toast} onDismiss={dismiss} />)}
            </ol>
          </section>
        </>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast precisa estar dentro de ToastProvider.");
  return context;
}
