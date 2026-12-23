import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { LANGUAGES, MESSAGES } from "./messages";
import "./language-menu.css";

const KEY = "shelf.lang";
const I18nContext = createContext(null);

/** Idioma salvo; na primeira visita, o do navegador (pt, en ou es), senão português. */
function initialLanguage() {
  try {
    const saved = localStorage.getItem(KEY);
    if (MESSAGES[saved]) return saved;
  } catch {
    // Sem armazenamento: segue para o idioma do navegador.
  }
  const browser = (navigator.language || "pt").slice(0, 2).toLowerCase();
  return MESSAGES[browser] ? browser : "pt";
}

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(initialLanguage);

  useEffect(() => {
    document.documentElement.lang = LANGUAGES.find((item) => item.id === lang)?.htmlLang || "pt-BR";
  }, [lang]);

  const setLang = useCallback((next) => {
    if (!MESSAGES[next]) return;
    setLangState(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Vale só nesta visita.
    }
  }, []);

  const t = useCallback((key) => MESSAGES[lang]?.[key] ?? MESSAGES.pt[key] ?? key, [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n precisa estar dentro de I18nProvider.");
  return context;
}

/** Botão de globo com a sigla do idioma; abre a lista dos três idiomas. */
export function LanguageMenu({ className = "" }) {
  const { lang, setLang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const current = LANGUAGES.find((item) => item.id === lang);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => { if (!rootRef.current?.contains(event.target)) setOpen(false); };
    const onKey = (event) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`lang-menu ${className}`}>
      <button type="button" className="lang-menu__button" aria-haspopup="listbox" aria-expanded={open} aria-label={`${t("lang.choose")}: ${current?.label}`} onClick={() => setOpen((value) => !value)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.3 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.3-3.5-8.5s1.1-6.1 3.5-8.5Z" /></svg>
        <span>{current?.short}</span>
      </button>
      {open && (
        <ul className="lang-menu__list" role="listbox" aria-label={t("lang.label")}>
          {LANGUAGES.map((item) => (
            <li key={item.id} role="option" aria-selected={item.id === lang}>
              <button type="button" lang={item.htmlLang} className={item.id === lang ? "is-active" : ""} onClick={() => { setLang(item.id); setOpen(false); }}>
                {item.label}
                {item.id === lang && <span aria-hidden="true">✓</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
