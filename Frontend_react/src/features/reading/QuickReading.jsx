import { useState } from "react";
import { apiRequest } from "@/lib/api";
import { useLibrary } from "@/app/LibraryContext";
import { useReadingSession } from "@/app/ReadingSessionContext";
import PageLogForm from "./PageLogForm";
import ReadingDial, { PlayIcon, StopIcon } from "./ReadingDial";
import useLogPages from "./useLogPages";

/**
 * Leitura rápida ao lado do livro em 3D: escolher o tempo no relógio, iniciar e acompanhar a contagem
 * regressiva sem abrir o painel completo. A sessão é a mesma do contexto global, então o aviso de meta
 * batida aparece mesmo se a pessoa fechar o livro antes do fim.
 * Ao encerrar, pergunta quantas páginas foram lidas (o tempo sozinho não move o progresso do livro).
 * Com `startLogging`, abre direto no registro de páginas, para quem leu fora do app.
 */
export default function QuickReading({ entry, startLogging = false, onDone }) {
  const { session, elapsed, loaded, start, stop } = useReadingSession();
  const { entries, syncEntry } = useLibrary();
  const { logPages } = useLogPages();
  const [minutes, setMinutes] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(null); // minutos da última sessão encerrada aqui
  const [logging, setLogging] = useState(startLogging);

  // A lista da biblioteca é a fonte mais nova (a página pode ter mudado depois que o livro foi aberto).
  const current = entries.find((item) => item.id === entry.id) || entry;
  const bookId = entry.book.id;
  const running = session?.book === bookId;
  const elsewhere = Boolean(session) && !running;
  const finished = current.status === "READ";

  async function run(action) {
    setSaving(true);
    setError("");
    try {
      await action();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  const begin = () =>
    run(async () => {
      await start({ book: bookId, target_minutes: minutes || null, target_pages: null, chapter_notes: "", page_notes: "" });
      setSaved(null);
      setLogging(false);
      // Quem começa a ler um livro da lista de desejos passa a "Lendo", como no painel completo.
      if (current.status === "WANT_TO_READ") {
        const updated = await apiRequest(`/library/${entry.id}/`, {
          method: "PATCH",
          body: JSON.stringify({ pages_read: Number(current.pages_read) || 0, status: "READING" }),
        });
        syncEntry(updated);
      }
    });

  const end = () =>
    run(async () => {
      const ended = await stop();
      if (running) {
        setSaved(Math.max(1, Math.round(ended.duration_seconds / 60)));
        if (!finished) setLogging(true);
      }
      setMinutes(0);
    });

  async function savePages(page) {
    await logPages(current, page, { onOpenProgress: onDone });
    setLogging(false);
    setSaved(null);
  }

  const targetMinutes = running ? session.target_minutes : minutes || null;
  const sessionText = saved ? `Sessão salva · ${saved} ${saved === 1 ? "minuto" : "minutos"} de leitura.` : "";

  if (logging) {
    return (
      <section className="qr qr--log" aria-label={`Registrar páginas de ${entry.book.title}`}>
        <PageLogForm
          pagesRead={Number(current.pages_read) || 0}
          total={current.book.total_pages}
          bookId={current.book.id}
          lead={saved ? `${sessionText} Até onde você chegou?` : "Leu fora do app? Conte até onde chegou."}
          onSave={savePages}
          onCancel={() => setLogging(false)}
        />
      </section>
    );
  }

  return (
    <section className="qr" aria-label={`Leitura de ${entry.book.title}`}>
      <ReadingDial
        running={running}
        elsewhere={elsewhere}
        elapsed={running ? elapsed : 0}
        targetMinutes={targetMinutes}
        todaySeconds={0}
        goal={0}
        selectable={!running && !elsewhere && loaded && !saving}
        onSelect={setMinutes}
        action={
          elsewhere ? (
            <button type="button" className="rp-btn rp-btn--ink rp-dial__action" disabled={saving} onClick={end}>
              Encerrar a outra leitura
            </button>
          ) : (
            <button
              type="button"
              className={`rp-btn rp-btn--main rp-dial__action${running ? " is-stop" : ""}`}
              disabled={!loaded || saving}
              onClick={running ? end : begin}
            >
              <span className="rp-dial__icon" aria-hidden="true">{running ? <StopIcon /> : <PlayIcon />}</span>
              {saving ? "Salvando…" : running ? "Encerrar leitura" : minutes ? `Ler por ${minutes} min` : "Iniciar leitura livre"}
            </button>
          )
        }
      />
      {saved && <p className="qr-saved" role="status">{sessionText}</p>}
      {!running && !finished && (
        <button type="button" className="qr-log-link" onClick={() => setLogging(true)}>
          Já leu sem cronômetro? Registrar páginas
        </button>
      )}
      {error && <p className="rp-error" role="alert">{error}</p>}
    </section>
  );
}
