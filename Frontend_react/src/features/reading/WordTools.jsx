import { useEffect, useId, useRef, useState } from "react";
import { apiRequest } from "@/lib/api";
import "./word-tools.css";

// Idiomas da tradução (os mesmos que o servidor aceita) e o último par usado, guardado neste aparelho.
export const TRANSLATION_LANGUAGES = [
  ["pt-BR", "Português"],
  ["en", "Inglês"],
  ["es", "Espanhol"],
  ["fr", "Francês"],
  ["it", "Italiano"],
  ["de", "Alemão"],
];
const PAIR_KEY = "shelf:traducao-idiomas";
const DICTIONARY_LANG_KEY = "shelf:dicionario-idioma";
const MAX_TEXT = 500;

function readStored(key, fallback) {
  try {
    return JSON.parse(window.localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function store(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // sem armazenamento: vale só nesta visita
  }
}

/** Modal nativo (<dialog>): foco preso dentro, Esc fecha, o fundo fica inerte. Abre e fecha conforme `open`. */
function Modal({ open, onClose, labelledBy, className = "", children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`wt-modal ${className}`.trim()}
      aria-labelledby={labelledBy}
      onClose={() => {
        // Fechado pelo código (outra ferramenta abriu no lugar): o estado já mudou, não há o que avisar.
        if (open) onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // Clique no fundo (fora do cartão) fecha.
        if (event.target === ref.current) onClose();
      }}
    >
      {open && <div className="wt-card">{children}</div>}
    </dialog>
  );
}

function CloseButton({ onClick }) {
  return (
    <button type="button" className="wt-close" aria-label="Fechar" onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
    </button>
  );
}

/**
 * Guarda a palavra (ou o trecho traduzido) em Anotações, como "Palavra", ligada ao livro e à página.
 * O retorno aparece no próprio modal: um aviso flutuante ficaria atrás do fundo escurecido do <dialog>.
 */
function useSaveWord(book, page) {
  const [status, setStatus] = useState({ saving: false, saved: false, error: "" });
  async function save(text) {
    setStatus({ saving: true, saved: false, error: "" });
    try {
      await apiRequest("/reading-notes/", { method: "POST", body: JSON.stringify({ book: book.id, kind: "WORD", page: page || null, text }) });
      setStatus({ saving: false, saved: true, error: "" });
    } catch (error) {
      setStatus({ saving: false, saved: false, error: error.message });
    }
  }
  return { save, ...status, reset: () => setStatus({ saving: false, saved: false, error: "" }) };
}

/** Linha do rodapé que confirma onde a palavra foi parar, ou diz por que não deu. */
function SaveStatus({ saver }) {
  if (saver.error) return <p className="wt-saved is-error" role="alert">{saver.error}</p>;
  if (saver.saved) return <p className="wt-saved" role="status">Está em Anotações, com o livro e a página.</p>;
  return null;
}

/**
 * Dicionário: a pessoa digita a palavra que achou no livro e vê o verbete (classe, definições, um exemplo e a
 * pronúncia). Dá para guardar a palavra em Anotações ou levá-la para a tradução.
 */
export function DictionaryDialog({ open, onClose, book, page, initialWord = "", onTranslate }) {
  const id = useId();
  const [word, setWord] = useState(initialWord);
  const [lang, setLang] = useState(() => readStored(DICTIONARY_LANG_KEY, "pt"));
  const [state, setState] = useState({ status: "idle", entry: null, message: "" });
  const [recent, setRecent] = useState([]);
  const saver = useSaveWord(book, page);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setWord(initialWord);
    setState({ status: "idle", entry: null, message: "" });
    saver.reset();
    if (initialWord) lookup(initialWord, lang);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function lookup(value = word, language = lang) {
    const term = value.trim();
    if (!term) {
      setState({ status: "error", entry: null, message: "Digite a palavra que quer consultar." });
      return;
    }
    setState({ status: "loading", entry: null, message: "" });
    saver.reset();
    try {
      const entry = await apiRequest(`/dictionary/?${new URLSearchParams({ word: term, lang: language })}`);
      setState({ status: "ready", entry, message: "" });
      setRecent((items) => [entry.word, ...items.filter((item) => item.toLowerCase() !== entry.word.toLowerCase())].slice(0, 6));
    } catch (error) {
      setState({ status: error.status === 404 ? "missing" : "error", entry: null, message: error.message });
    }
  }

  function changeLang(value) {
    setLang(value);
    store(DICTIONARY_LANG_KEY, value);
    if (word.trim()) lookup(word, value);
  }

  const entry = state.entry;
  const firstDefinition = entry?.senses?.[0]?.definitions?.[0]?.text || "";

  return (
    <Modal open={open} onClose={onClose} labelledBy={`${id}-title`} className="wt-modal--dictionary">
      <header className="wt-head">
        <span className="wt-head__icon wt-head__icon--dictionary" aria-hidden="true"><DictionaryIcon /></span>
        <div>
          <h2 id={`${id}-title`}>Dicionário</h2>
          <p>{book.title}{page ? `, pág. ${page}` : ""}</p>
        </div>
        <CloseButton onClick={onClose} />
      </header>

      <form
        className="wt-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          lookup();
        }}
      >
        <label className="wt-visually-hidden" htmlFor={`${id}-word`}>Palavra</label>
        <input
          ref={inputRef}
          id={`${id}-word`}
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck="false"
          maxLength={60}
          placeholder="Que palavra apareceu no livro?"
          value={word}
          onChange={(event) => setWord(event.target.value)}
        />
        <button type="submit" className="wt-primary" disabled={state.status === "loading"}>Consultar</button>
      </form>

      <div className="wt-langs" role="radiogroup" aria-label="Idioma da palavra">
        {[["pt", "Português"], ["en", "Inglês"]].map(([value, label]) => (
          <button key={value} type="button" role="radio" aria-checked={lang === value} className={lang === value ? "is-on" : ""} onClick={() => changeLang(value)}>
            {label}
          </button>
        ))}
      </div>

      <div className="wt-body" aria-live="polite" aria-busy={state.status === "loading"}>
        {state.status === "idle" && (
          <p className="wt-hint">Digite uma palavra ou expressão curta. As definições vêm do Wikcionário, em {lang === "pt" ? "português" : "inglês"}.</p>
        )}
        {state.status === "loading" && (
          <div className="wt-skeleton" aria-label="Consultando">
            <i /><i /><i />
          </div>
        )}
        {(state.status === "missing" || state.status === "error") && (
          <div className="wt-empty">
            <p>{state.message}</p>
            {state.status === "missing" && word.trim() && (
              <button type="button" className="wt-secondary" onClick={() => onTranslate(word.trim(), lang)}>Traduzir “{word.trim()}”</button>
            )}
          </div>
        )}
        {state.status === "ready" && entry && (
          <article className="wt-entry">
            <div className="wt-entry__head">
              <h3>{entry.word}</h3>
              {entry.pronunciation && <span className="wt-entry__ipa">{entry.pronunciation}</span>}
            </div>
            {entry.see_also && <p className="wt-entry__see">Verbete de “{entry.see_also}”, a outra grafia da palavra.</p>}
            {entry.senses.map((sense, index) => (
              <section key={`${sense.part_of_speech}-${index}`} className="wt-sense">
                {sense.part_of_speech && <p className="wt-sense__pos">{sense.part_of_speech}</p>}
                <ol>
                  {sense.definitions.map((definition, position) => (
                    <li key={position}>
                      {definition.text}
                      {definition.example && <q>{definition.example}</q>}
                    </li>
                  ))}
                </ol>
              </section>
            ))}
            <p className="wt-source">
              Fonte: <a href={entry.source_url} target="_blank" rel="noreferrer noopener">{entry.source}</a>, licença CC BY-SA.
            </p>
          </article>
        )}
      </div>

      {recent.length > 1 && (
        <div className="wt-recent">
          <span>Consultadas agora</span>
          {recent.slice(1).map((item) => (
            <button key={item} type="button" onClick={() => { setWord(item); lookup(item); }}>{item}</button>
          ))}
        </div>
      )}

      <footer className="wt-foot">
        <SaveStatus saver={saver} />
        <button type="button" className="wt-secondary" disabled={state.status !== "ready"} onClick={() => onTranslate(entry?.word || word.trim(), lang)}>
          <TranslateIcon /> Traduzir
        </button>
        <button
          type="button"
          className="wt-primary"
          disabled={state.status !== "ready" || saver.saving || saver.saved}
          onClick={() => saver.save(`${entry.word}: ${firstDefinition}`)}
        >
          {saver.saved ? "Guardada em Anotações" : saver.saving ? "Guardando…" : "Guardar em Anotações"}
        </button>
      </footer>
    </Modal>
  );
}

/**
 * Tradução: palavra ou trecho curto do livro, entre os idiomas da lista. Mostra a tradução, outras opções
 * (quando a palavra tem mais de um sentido) e deixa copiar ou guardar em Anotações.
 */
export function TranslateDialog({ open, onClose, book, page, initialText = "", initialSource = "" }) {
  const id = useId();
  const [pair, setPair] = useState(() => readStored(PAIR_KEY, { source: "en", target: "pt-BR" }));
  const [text, setText] = useState(initialText);
  const [state, setState] = useState({ status: "idle", result: null, message: "" });
  const [copied, setCopied] = useState(false);
  const saver = useSaveWord(book, page);
  const fieldRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setText(initialText);
    setState({ status: "idle", result: null, message: "" });
    setCopied(false);
    saver.reset();
    // Veio do dicionário: o texto está no idioma da palavra consultada; o destino é o último usado (ou português).
    let languages = pair;
    if (initialSource && initialSource !== pair.source) {
      const target = initialSource === "pt-BR" ? (pair.source !== "pt-BR" ? pair.source : "en") : "pt-BR";
      languages = { source: initialSource, target };
      setPair(languages);
    }
    if (initialText) translate(initialText, languages);
    const timer = window.setTimeout(() => fieldRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function choose(next) {
    setPair(next);
    store(PAIR_KEY, next);
    setState({ status: "idle", result: null, message: "" });
  }

  function swap() {
    const next = { source: pair.target, target: pair.source };
    choose(next);
    if (state.result) {
      setText(state.result.translation);
      translate(state.result.translation, next);
    }
  }

  async function translate(value = text, languages = pair) {
    const content = value.trim();
    if (!content) {
      setState({ status: "error", result: null, message: "Digite o que quer traduzir." });
      return;
    }
    setState({ status: "loading", result: null, message: "" });
    setCopied(false);
    saver.reset();
    try {
      const result = await apiRequest("/translate/", { method: "POST", body: JSON.stringify({ text: content, ...languages }) });
      setState({ status: "ready", result, message: "" });
    } catch (error) {
      setState({ status: "error", result: null, message: error.message });
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(state.result.translation);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const name = (code) => TRANSLATION_LANGUAGES.find(([value]) => value === code)?.[1] || code;
  const result = state.result;

  return (
    <Modal open={open} onClose={onClose} labelledBy={`${id}-title`} className="wt-modal--translate">
      <header className="wt-head">
        <span className="wt-head__icon wt-head__icon--translate" aria-hidden="true"><TranslateIcon /></span>
        <div>
          <h2 id={`${id}-title`}>Tradução</h2>
          <p>{book.title}{page ? `, pág. ${page}` : ""}</p>
        </div>
        <CloseButton onClick={onClose} />
      </header>

      <div className="wt-pair">
        <label>
          <span>De</span>
          <select value={pair.source} onChange={(event) => choose({ source: event.target.value, target: event.target.value === pair.target ? pair.source : pair.target })}>
            {TRANSLATION_LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button type="button" className="wt-swap" aria-label="Inverter os idiomas" onClick={swap}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h12l-3-3M17 17H5l3 3" /></svg>
        </button>
        <label>
          <span>Para</span>
          <select value={pair.target} onChange={(event) => choose({ target: event.target.value, source: event.target.value === pair.source ? pair.target : pair.source })}>
            {TRANSLATION_LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>

      <form
        className="wt-translate"
        onSubmit={(event) => {
          event.preventDefault();
          translate();
        }}
      >
        <label className="wt-visually-hidden" htmlFor={`${id}-text`}>Texto em {name(pair.source)}</label>
        <textarea
          ref={fieldRef}
          id={`${id}-text`}
          rows={3}
          maxLength={MAX_TEXT}
          placeholder={`Palavra ou trecho em ${name(pair.source).toLowerCase()}`}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              translate();
            }
          }}
        />
        <div className="wt-translate__meta">
          <span>{text.length}/{MAX_TEXT}</span>
          <button type="submit" className="wt-primary" disabled={state.status === "loading"}>Traduzir</button>
        </div>
      </form>

      <div className="wt-body" aria-live="polite" aria-busy={state.status === "loading"}>
        {state.status === "idle" && <p className="wt-hint">Enter traduz; Shift+Enter quebra a linha. Até {MAX_TEXT} caracteres por vez.</p>}
        {state.status === "loading" && (
          <div className="wt-skeleton" aria-label="Traduzindo">
            <i /><i />
          </div>
        )}
        {state.status === "error" && <div className="wt-empty"><p>{state.message}</p></div>}
        {state.status === "ready" && result && (
          <article className="wt-result">
            <p className="wt-result__lang">{name(result.target)}</p>
            <p className="wt-result__text" lang={result.target}>{result.translation}</p>
            {result.alternatives?.length > 0 && (
              <p className="wt-result__alts">
                Também: {result.alternatives.map((item, index) => (
                  <span key={item}>{index > 0 && ", "}<button type="button" onClick={() => navigator.clipboard?.writeText(item)} title="Copiar">{item}</button></span>
                ))}
              </p>
            )}
            <p className="wt-source">
              {result.provider === "Wiktionary"
                ? "Traduções do dicionário Wiktionary, licença CC BY-SA. A primeira é a mais comum; confira o sentido no livro."
                : `Tradução automática do ${result.provider}. Confira o sentido no contexto do livro.`}
            </p>
          </article>
        )}
      </div>

      <footer className="wt-foot">
        <SaveStatus saver={saver} />
        <button type="button" className="wt-secondary" disabled={state.status !== "ready"} onClick={copy}>{copied ? "Copiada" : "Copiar"}</button>
        <button
          type="button"
          className="wt-primary"
          disabled={state.status !== "ready" || saver.saving || saver.saved}
          onClick={() => saver.save(`${result.text} → ${result.translation}`)}
        >
          {saver.saved ? "Guardada em Anotações" : saver.saving ? "Guardando…" : "Guardar em Anotações"}
        </button>
      </footer>
    </Modal>
  );
}

export function DictionaryIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 4.5h10.5A2.5 2.5 0 0 1 18 7v12.5H7.5A2.5 2.5 0 0 1 5 17V4.5Z" />
      <path d="M5 17a2.5 2.5 0 0 1 2.5-2.5H18" />
      <path d="M9.2 11.2 11 6.8l1.8 4.4M9.8 9.9h2.4" />
    </svg>
  );
}

export function TranslateIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 6h9M8.5 4v2M6 6c.6 3 2.6 5.4 5 6.6M11 6c-.6 3.4-2.8 6-6 7.4" />
      <path d="M12.5 20l3.5-8 3.5 8M13.6 17.5h4.8" />
    </svg>
  );
}
