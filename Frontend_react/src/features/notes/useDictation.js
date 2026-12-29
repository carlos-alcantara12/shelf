import { useEffect, useRef, useState } from "react";

const Recognition = typeof window === "undefined" ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null;

/** O navegador transcreve fala (Chrome, Edge, Safari)? Onde não, os botões de voz nem aparecem. */
export const dictationSupported = Boolean(Recognition);

/**
 * Ditado pelo próprio navegador (Web Speech API, pt-BR). Sem servidor e sem custo; onde o navegador
 * não oferece, `supported` é falso e o botão nem aparece. Cada trecho reconhecido vai para `onText`.
 */
export default function useDictation(onText) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recognitionRef = useRef(null);
  const onTextRef = useRef(onText);

  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  useEffect(() => () => recognitionRef.current?.abort(), []);

  function start() {
    if (!Recognition || listening) return;
    const recognition = new Recognition();
    recognition.lang = "pt-BR";
    recognition.interimResults = false;
    recognition.continuous = true;
    recognition.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        if (event.results[index].isFinal) onTextRef.current(event.results[index][0].transcript.trim());
      }
    };
    recognition.onerror = (event) => {
      setError(event.error === "not-allowed" ? "Libere o microfone no navegador para ditar." : event.error === "no-speech" ? "" : "O ditado parou. Tente de novo.");
    };
    // Só a escuta atual desliga o indicador (uma anterior, já trocada, pode terminar depois).
    recognition.onend = () => {
      if (recognitionRef.current === recognition) setListening(false);
    };
    recognitionRef.current = recognition;
    setError("");
    setListening(true);
    recognition.start();
  }

  function stop() {
    recognitionRef.current?.stop();
  }

  return { supported: Boolean(Recognition), listening, error, start, stop };
}
