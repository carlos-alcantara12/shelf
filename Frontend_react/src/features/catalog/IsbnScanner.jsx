import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./isbn-scanner.css";

/** Leitura de código de barras pelo próprio navegador (Barcode Detection API); sem biblioteca extra. */
export const canScanIsbn = typeof window !== "undefined" && "BarcodeDetector" in window && Boolean(navigator.mediaDevices?.getUserMedia);

const isIsbn = (value) => /^(97[89]\d{10}|\d{9}[\dX])$/.test(value);

export default function IsbnScanner({ onFound, onClose }) {
  const videoRef = useRef(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stream = null;
    let frame = 0;
    let stopped = false;
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);

    (async () => {
      try {
        const detector = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a"] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped) return;
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play();
        const scan = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(video);
            const isbn = codes.map((code) => code.rawValue.replace(/\D/g, "")).find(isIsbn);
            if (isbn) {
              stopped = true;
              navigator.vibrate?.(60);
              onFound(isbn);
              return;
            }
          } catch {
            // Quadro ainda sem imagem: tenta no próximo.
          }
          frame = window.setTimeout(scan, 250);
        };
        scan();
      } catch (scanError) {
        setError(scanError.name === "NotAllowedError" ? "Libere a câmera no navegador para ler o código." : "Não deu para abrir a câmera neste aparelho.");
      }
    })();

    return () => {
      stopped = true;
      window.clearTimeout(frame);
      stream?.getTracks().forEach((track) => track.stop());
      document.removeEventListener("keydown", onKey);
    };
  }, [onFound, onClose]);

  return createPortal(
    <div className="isbn-scan" role="presentation" onClick={onClose}>
      <div className="isbn-scan__panel" role="dialog" aria-modal="true" aria-label="Ler código de barras do livro" onClick={(event) => event.stopPropagation()}>
        <div className="isbn-scan__view">
          <video ref={videoRef} muted playsInline />
          <span className="isbn-scan__frame" aria-hidden="true" />
        </div>
        <p role="status">{error || "Aponte para o código de barras da contracapa (ISBN)."}</p>
        <button type="button" className="isbn-scan__close" onClick={onClose}>Cancelar</button>
      </div>
    </div>,
    document.body,
  );
}
