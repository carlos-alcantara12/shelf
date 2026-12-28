import { useState } from "react";
import { apiRequest } from "@/lib/api";
import { useLibrary } from "@/app/LibraryContext";
import { useReadingSession } from "@/app/ReadingSessionContext";
import PageLogForm from "./PageLogForm";
import useLogPages from "./useLogPages";
import "./reading-timer.css";

const DURATIONS = [0, 15, 25, 45, 60]; // 0 = leitura livre, sem tempo

/** 1:05:09 ou 25:00: horas só quando houver. */
function clockText(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (value) => String(value).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/**
 * Tela de leitura ao lado do livro em 3D, no padrão dos timers de foco (tempo grande, poucos controles,
 * sessão previsível antes de começar):
 * - parada: o tempo da sessão em destaque, as durações para escolher e um botão "Começar";
 * - lendo: o tempo (que falta, ou que passou na leitura livre), uma linha fina de progresso e "Encerrar".
 * A sessão é a do contexto global; ao encerrar, o resumo pergunta em que página a pessoa parou.
 * Com `startLogging`, abre direto no registro de páginas, para quem leu fora do app.
 */
export default function QuickReading({ entry, startLogging = false, onDone }) {
  const { session, elapsed, loaded, start, stop } = useReadingSession();
  const { entries, syncEntry } = useLibrary();
  const { logPages } = useLogPages();
  const [minutes, setMinutes] = useState(25);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [logging, setLogging] = useState(startLogging);
  // "Já comecei" num livro sem páginas registradas: a página informada é o ponto de partida, não leitura nova.
  const [startingPoint] = useState(() => startLogging && entry.status !== "READ" && !(Number(entry.pages_read) > 0));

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
      // Quem começa a ler um livro de "Quero ler" (ou retoma um pausado) passa a "Lendo".
      if (current.status === "WANT_TO_READ" || current.status === "PAUSED") {
        const updated = await apiRequest(`/library/${entry.id}/`, {
          method: "PATCH",
          body: JSON.stringify({ pages_read: Number(current.pages_read) || 0, status: "READING" }),
        });
        syncEntry(updated);
      }
    });

  // O resumo de fim de sessão (página em que parou) abre sozinho, para qualquer tela que encerrar.
  const end = () => run(() => stop());

  async function savePages(page, details) {
    await logPages(current, page, { onOpenProgress: onDone, details, baseline: startingPoint && !(Number(current.pages_read) > 0) });
    setLogging(false);
  }

  if (logging) {
    return (
      <section className="qr qr--log" aria-label={`Registrar páginas de ${entry.book.title}`}>
        <PageLogForm
          pagesRead={Number(current.pages_read) || 0}
          total={current.book.total_pages}
          onSave={savePages}
          withDetails={!startingPoint}
          onCancel={() => setLogging(false)}
        />
      </section>
    );
  }

  const target = running && session.target_minutes ? session.target_minutes * 60 : null;
  const done = Boolean(target) && elapsed >= target;
  let time = minutes ? clockText(minutes * 60) : "Livre";
  let caption = minutes ? "minutos de leitura" : "leitura sem tempo marcado";
  if (running) {
    time = target && !done ? clockText(target - elapsed) : clockText(elapsed);
    if (done) caption = `${session.target_minutes} min concluídos · continue se quiser`;
    else caption = target ? `restantes de ${session.target_minutes} min` : "leitura livre";
  } else if (elsewhere) {
    time = clockText(0);
    caption = "outra leitura em andamento";
  }
  const progress = target ? Math.min(1, elapsed / target) : 0;
  const state = elsewhere ? "is-blocked" : done ? "is-done" : running ? "is-running" : "";

  return (
    <section className={`qr rt ${state}`} aria-label={`Leitura de ${entry.book.title}`}>
      <div className="rt-face">
        <p className={`rt-time${time === "Livre" ? " is-word" : ""}`} role="timer" aria-live="off">{time}</p>
        <p className="rt-caption">
          {running && !done && <i className="rt-pulse" aria-hidden="true" />}
          {caption}
        </p>
        <div className="rt-line" aria-hidden="true">
          <i style={{ transform: `scaleX(${running ? (target ? progress : 1) : 0})` }} />
        </div>
      </div>

      {!running && !elsewhere && (
        <div className="rt-durations" role="radiogroup" aria-label="Tempo da sessão">
          {DURATIONS.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={minutes === value}
              className={minutes === value ? "is-on" : ""}
              disabled={!loaded || saving}
              aria-label={value ? `${value} minutos` : "Leitura livre, sem tempo"}
              onClick={() => setMinutes(value)}
            >
              {value || "Livre"}
            </button>
          ))}
        </div>
      )}

      {elsewhere ? (
        <button type="button" className="rt-btn rt-btn--quiet" disabled={saving} onClick={end}>Encerrar a outra leitura</button>
      ) : running ? (
        <button type="button" className="rt-btn rt-btn--quiet" disabled={saving} onClick={end}>{saving ? "Salvando…" : "Encerrar leitura"}</button>
      ) : (
        <button type="button" className="rt-btn" disabled={!loaded || saving} onClick={begin}>{saving ? "Começando…" : "Começar"}</button>
      )}

      {!running && !elsewhere && !finished && (
        <button type="button" className="rt-link" onClick={() => setLogging(true)}>Registrar páginas sem cronômetro</button>
      )}
      {error && <p className="rt-error" role="alert">{error}</p>}
    </section>
  );
}
