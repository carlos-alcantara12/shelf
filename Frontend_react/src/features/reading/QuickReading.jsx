import { useEffect, useId, useState } from "react";
import { apiRequest } from "@/lib/api";
import { useLibrary } from "@/app/LibraryContext";
import { useReadingSession } from "@/app/ReadingSessionContext";
import { useToast } from "@/app/ToastContext";
import NoteField from "@/features/notes/NoteField";
import { dictationSupported } from "@/features/notes/useDictation";
import PageLogForm from "./PageLogForm";
import useLogPages from "./useLogPages";
import "./reading-timer.css";

const DURATIONS = [0, 15, 25, 45, 60]; // 0 = leitura livre, sem tempo
const PAGE_GOALS = [0, 5, 10, 20, 30, 50]; // 0 = sem meta de páginas
const PAGE_GOAL_KEY = "shelf:meta-paginas-sessao";
const NOTE_KINDS = [["IDEA", "Ideia"], ["QUOTE", "Citação"], ["VERSE", "Verso"]];
const NOTE_TEXT = {
  IDEA: { label: "O que você pensou", placeholder: "Digite ou toque no microfone e fale", missing: "Escreva a ideia.", saved: "Ideia guardada" },
  QUOTE: { label: "O trecho, como está no livro", placeholder: "Digite ou leia o trecho em voz alta", missing: "Escreva a citação.", saved: "Citação guardada" },
  VERSE: { label: "O verso, uma linha por verso", placeholder: "Quebre a linha onde o poema quebra", missing: "Escreva o verso.", saved: "Verso guardado" },
};

/** A última meta de páginas escolhida neste aparelho, para a próxima sessão já começar com ela. */
function savedPageGoal() {
  try {
    const value = Number(window.localStorage.getItem(PAGE_GOAL_KEY));
    return PAGE_GOALS.includes(value) ? value : 0;
  } catch {
    return 0;
  }
}

/** 1:05:09 ou 25:00: horas só quando houver. */
export function clockText(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (value) => String(value).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/**
 * O tempo de uma sessão como o relógio grande mostra: o que falta, quando há tempo marcado e ele ainda
 * não acabou; o que passou, na leitura livre ou depois da meta. O mini cronômetro e a aba usam o mesmo.
 */
export function sessionClock(session, elapsed) {
  const target = session?.target_minutes ? session.target_minutes * 60 : null;
  const done = Boolean(target) && elapsed >= target;
  return {
    target,
    done,
    time: target && !done ? clockText(target - elapsed) : clockText(elapsed),
    progress: target ? Math.min(1, elapsed / target) : 0,
  };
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
  const { session, elapsed, paused, loaded, start, stop, pause, resume, discard, showBigClock } = useReadingSession();
  const { notify } = useToast();
  const [noting, setNoting] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const pageGoalId = useId();
  // Este relógio está na tela: o mini cronômetro some enquanto isso.
  useEffect(() => showBigClock(), [showBigClock]);
  const { entries, syncEntry } = useLibrary();
  const { logPages } = useLogPages();
  const [minutes, setMinutes] = useState(25);
  const [pageGoal, setPageGoal] = useState(savedPageGoal);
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
      await start({ book: bookId, target_minutes: minutes || null, target_pages: pageGoal || null, chapter_notes: "", page_notes: "" });
      try {
        window.localStorage.setItem(PAGE_GOAL_KEY, String(pageGoal));
      } catch {
        // Sem armazenamento: a próxima sessão começa sem meta.
      }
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
  // Descartar pede confirmação na própria tela: o tempo some de vez, sem resumo nem página.
  const throwAway = () =>
    run(async () => {
      await discard(session.id);
      setDiscarding(false);
      notify({ title: "Sessão descartada", description: "Esse tempo não entrou na sua leitura. As anotações ficaram." });
    });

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

  const clock = running ? sessionClock(session, elapsed) : { target: null, done: false, progress: 0 };
  const { target, done } = clock;
  let time = minutes ? clockText(minutes * 60) : "Livre";
  let caption = minutes ? "minutos de leitura" : "leitura sem tempo marcado";
  if (running) {
    time = clock.time;
    if (paused) caption = "leitura pausada";
    else if (done) caption = `${session.target_minutes} min concluídos · continue se quiser`;
    else caption = target ? `restantes de ${session.target_minutes} min` : "leitura livre";
  } else if (elsewhere) {
    time = clockText(0);
    caption = "outra leitura em andamento";
  }
  const { progress } = clock;
  // Meta de páginas da sessão: até que página ler, contando de onde a sessão começou.
  const total = current.book.total_pages;
  const goalStart = Number(session?.start_page ?? current.pages_read) || 0;
  const goalPage = running && session.target_pages ? Math.min(goalStart + session.target_pages, total || Infinity) : null;
  const state = elsewhere ? "is-blocked" : paused && running ? "is-paused" : done ? "is-done" : running ? "is-running" : "";

  if (running && noting) {
    return (
      <section className={`qr rt ${state}`} aria-label={`Anotar durante a leitura de ${entry.book.title}`}>
        <p className="rt-mini" role="timer" aria-live="off">{time} · {caption}</p>
        <SessionNote entry={current} paused={paused} voice={noting === "voice"} onClose={() => setNoting(false)} />
      </section>
    );
  }

  return (
    <section className={`qr rt ${state}`} aria-label={`Leitura de ${entry.book.title}`}>
      <div className="rt-face">
        <p className={`rt-time${time === "Livre" ? " is-word" : ""}`} role="timer" aria-live="off">{time}</p>
        <p className="rt-caption">
          {running && !done && !paused && <i className="rt-pulse" aria-hidden="true" />}
          {caption}
        </p>
        <div className="rt-line" aria-hidden="true">
          <i style={{ transform: `scaleX(${running ? (target ? progress : 1) : 0})` }} />
        </div>
        {goalPage !== null && (
          <p className="rt-goal-line">
            Meta: {session.target_pages} {session.target_pages === 1 ? "página" : "páginas"} · até a pág. {goalPage}
          </p>
        )}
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

      {!running && !elsewhere && !finished && (
        <div className="rt-pagegoal">
          <p id={`${pageGoalId}-label`}>Qual sua meta de páginas?</p>
          <div className="rt-durations rt-durations--pages" role="radiogroup" aria-labelledby={`${pageGoalId}-label`}>
            {PAGE_GOALS.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={pageGoal === value}
                className={pageGoal === value ? "is-on" : ""}
                disabled={!loaded || saving}
                aria-label={value ? `${value} páginas` : "Sem meta de páginas"}
                onClick={() => setPageGoal(value)}
              >
                {value || "Sem"}
              </button>
            ))}
          </div>
        </div>
      )}

      {elsewhere ? (
        <button type="button" className="rt-btn rt-btn--quiet" disabled={saving} onClick={end}>Encerrar a outra leitura</button>
      ) : running && discarding ? (
        <div className="rt-discard" role="group" aria-labelledby={`${pageGoalId}-discard`}>
          <p id={`${pageGoalId}-discard`}>
            <strong>Descartar esta sessão?</strong>
            O tempo não entra na sua leitura. As anotações feitas nela ficam.
          </p>
          <div className="rt-controls">
            <button type="button" className="rt-btn rt-btn--quiet" disabled={saving} onClick={() => setDiscarding(false)}>Continuar lendo</button>
            <button type="button" className="rt-btn rt-btn--danger" disabled={saving} onClick={throwAway}>{saving ? "Descartando…" : "Descartar"}</button>
          </div>
        </div>
      ) : running ? (
        <>
          <div className="rt-controls">
            <button type="button" className="rt-btn rt-btn--quiet" disabled={saving} onClick={() => run(paused ? resume : pause)}>
              {paused ? "Retomar" : "Pausar"}
            </button>
            <button type="button" className="rt-btn rt-btn--quiet" disabled={saving} onClick={end}>{saving ? "Salvando…" : "Encerrar"}</button>
          </div>
          <div className="rt-note-links">
            <button type="button" className="rt-link" onClick={() => setNoting("text")}>Anotar ideia, citação ou verso</button>
            {dictationSupported && (
              <button type="button" className="rt-link rt-link--voice" onClick={() => setNoting("voice")}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>
                Falar uma ideia
              </button>
            )}
          </div>
          <button type="button" className="rt-link rt-link--discard" disabled={saving} onClick={() => setDiscarding(true)}>Descartar sessão</button>
        </>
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

/**
 * Ideia, citação ou verso anotado no meio da sessão, sem parar o tempo. Vai para Anotações, ligada ao livro e à página.
 * Dá para falar em vez de digitar: o navegador transcreve (com `voice`, já abre ouvindo).
 */
function SessionNote({ entry, paused, voice = false, onClose }) {
  const { notify } = useToast();
  const id = useId();
  const total = entry.book.total_pages;
  const [kind, setKind] = useState("IDEA");
  const [page, setPage] = useState(String(Number(entry.pages_read) || ""));
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(event) {
    event.preventDefault();
    const typed = page.trim() === "" ? null : Number.parseInt(page, 10);
    if (!text.trim()) {
      setError(NOTE_TEXT[kind].missing);
      return;
    }
    if (typed !== null && (!Number.isFinite(typed) || typed < 1 || (total && typed > total))) {
      setError(total ? `Use uma página de 1 a ${total}.` : "Use uma página a partir de 1.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await apiRequest("/reading-notes/", { method: "POST", body: JSON.stringify({ book: entry.book.id, kind, page: typed, text: text.trim() }) });
      notify({ title: NOTE_TEXT[kind].saved, description: paused ? "Está em Anotações. A leitura segue pausada." : "Está em Anotações. O tempo continua contando." });
      onClose();
    } catch (saveError) {
      setError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <form className="rt-note" onSubmit={save}>
      <div className="rt-durations" role="radiogroup" aria-label="Tipo de anotação">
        {NOTE_KINDS.map(([value, label]) => (
          <button key={value} type="button" role="radio" aria-checked={kind === value} className={kind === value ? "is-on" : ""} onClick={() => setKind(value)}>
            {label}
          </button>
        ))}
      </div>
      <div className="rt-note__field">
        <NoteField
          value={text}
          onChange={setText}
          label={NOTE_TEXT[kind].label}
          placeholder={NOTE_TEXT[kind].placeholder}
          autoFocus={!voice}
          listenOnMount={voice}
          lineByLine={kind === "VERSE"}
        />
      </div>
      <label className="rt-note__page" htmlFor={`${id}-page`}>
        <span>Página</span>
        <input id={`${id}-page`} type="number" inputMode="numeric" min={1} max={total || undefined} placeholder="—" value={page} onChange={(event) => setPage(event.target.value)} />
      </label>
      {error && <p className="rt-error" role="alert">{error}</p>}
      <div className="rt-controls">
        <button type="button" className="rt-btn rt-btn--quiet" onClick={onClose}>Voltar</button>
        <button type="submit" className="rt-btn" disabled={saving}>{saving ? "Guardando…" : "Guardar"}</button>
      </div>
    </form>
  );
}
