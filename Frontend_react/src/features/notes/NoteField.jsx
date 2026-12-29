import { useCallback, useEffect, useId, useRef } from "react";
import useDictation from "./useDictation";
import "./notes.css";

export const NOTE_LIMIT = 2000;

/** Caixa de texto da anotação, com botão de ditado quando o navegador suporta. */
export default function NoteField({ value, onChange, label = "O que ficou deste trecho?", placeholder = "Uma ideia, uma frase, uma pergunta…", autoFocus = false, listenOnMount = false, lineByLine = false }) {
  const id = useId();
  // No verso, cada frase ditada vira uma linha; no resto, as frases seguem no mesmo parágrafo.
  const append = useCallback(
    (text) => onChange((current) => (current ? `${current.trimEnd()}${lineByLine ? "\n" : " "}${text}` : text).slice(0, NOTE_LIMIT)),
    [onChange, lineByLine],
  );
  const dictation = useDictation(append);
  // "Falar uma ideia": o campo já abre ouvindo, logo depois do toque que o abriu.
  const startRef = useRef(dictation.start);
  useEffect(() => {
    startRef.current = dictation.start;
  });
  useEffect(() => {
    if (listenOnMount) startRef.current();
  }, [listenOnMount]);

  return (
    <div className="note-field">
      <label htmlFor={id}>{label}</label>
      <div className="note-field__box">
        <textarea
          id={id}
          rows={3}
          maxLength={NOTE_LIMIT}
          value={value}
          placeholder={placeholder}
          autoFocus={autoFocus}
          onChange={(event) => onChange(event.target.value)}
        />
        {dictation.supported && (
          <button
            type="button"
            className={`note-field__mic${dictation.listening ? " is-on" : ""}`}
            onClick={dictation.listening ? dictation.stop : dictation.start}
            aria-pressed={dictation.listening}
            aria-label={dictation.listening ? "Parar ditado" : "Ditar anotação"}
            title={dictation.listening ? "Parar ditado" : "Ditar anotação"}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>
          </button>
        )}
      </div>
      <p className="note-field__meta" aria-live="polite">
        {dictation.listening ? "Ouvindo… fale e toque de novo para parar." : dictation.error}
        {value.length > NOTE_LIMIT - 200 && <span>{value.length}/{NOTE_LIMIT}</span>}
      </p>
    </div>
  );
}
