import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiRequest } from "@/lib/api";
import { useLibrary } from "@/app/LibraryContext";
import { useReadingSession } from "@/app/ReadingSessionContext";
import { useToast } from "@/app/ToastContext";
import NoteField from "@/features/notes/NoteField";
import PageLogForm from "./PageLogForm";
import useLogPages from "./useLogPages";
import { DictionaryDialog, DictionaryIcon, Modal, TranslateDialog, TranslateIcon } from "./WordTools";
import "./reading-timer.css";

// A pessoa define o tempo e a meta; 0 = leitura livre / sem meta. O − e o + andam de 5 em 5 min e de 1 em 1 página.
const MAX_MINUTES = 600;
const MAX_PAGES = 2000;
const MINUTES_KEY = "shelf:tempo-sessao";
const PAGE_GOAL_KEY = "shelf:meta-paginas-sessao";
const NOTE_KINDS = [["IDEA", "Ideia"], ["QUOTE", "Citação"], ["VERSE", "Verso"]];
const NOTE_TEXT = {
  IDEA: { label: "O que você pensou", placeholder: "Digite ou toque no microfone e fale", missing: "Escreva a ideia.", saved: "Ideia guardada" },
  QUOTE: { label: "O trecho, como está no livro", placeholder: "Digite ou leia o trecho em voz alta", missing: "Escreva a citação.", saved: "Citação guardada" },
  VERSE: { label: "O verso, uma linha por verso", placeholder: "Quebre a linha onde o poema quebra", missing: "Escreva o verso.", saved: "Verso guardado" },
};

/** O último tempo ou meta escolhidos neste aparelho, para a próxima sessão já começar com eles. */
function savedNumber(key, fallback, max) {
  try {
    const stored = window.localStorage.getItem(key);
    const value = Number(stored);
    return stored !== null && Number.isInteger(value) && value >= 0 && value <= max ? value : fallback;
  } catch {
    return fallback;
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
 * Tela da sessão de leitura, ao lado do livro em 3D (referência: a tela de sessão do Ziggur, no Café e Linho):
 * o tempo grande em serifa, um medalhão que mostra o estado (parada, lendo, pausada, meta cumprida) com o anel de
 * progresso, a linha de apoio e, no rodapé, a barra de ações de largura total (Voltar / Começar sessão; durante a
 * leitura, Pausar / Encerrar sessão). Antes de começar, só o tempo e a meta de páginas; durante a
 * leitura, anotar, consultar o dicionário e traduzir, sem parar o tempo.
 * A sessão é a do contexto global; ao encerrar, o resumo pergunta em que página a pessoa parou.
 * Com `startLogging`, abre direto no registro de páginas, para quem leu fora do app.
 */
export default function QuickReading({ entry, startLogging = false, onDone, onBack }) {
  const { session, elapsed, paused, loaded, start, stop, pause, resume, discard, showBigClock } = useReadingSession();
  const { notify } = useToast();
  const [noting, setNoting] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  // Ferramenta aberta por cima da sessão: { kind: "dictionary", word } ou { kind: "translate", text }.
  const [tool, setTool] = useState(null);
  const pageGoalId = useId();
  // Este relógio está na tela: o mini cronômetro some enquanto isso.
  useEffect(() => showBigClock(), [showBigClock]);
  const { entries, syncEntry } = useLibrary();
  const { logPages } = useLogPages();
  const [minutes, setMinutes] = useState(() => savedNumber(MINUTES_KEY, 25, MAX_MINUTES));
  const [pageGoal, setPageGoal] = useState(() => savedNumber(PAGE_GOAL_KEY, 0, MAX_PAGES));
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
        window.localStorage.setItem(MINUTES_KEY, String(minutes));
        window.localStorage.setItem(PAGE_GOAL_KEY, String(pageGoal));
      } catch {
        // Sem armazenamento: a próxima sessão começa com 25 min e sem meta.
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
  // Descartar pede confirmação num modal: o tempo some de vez, sem resumo nem página.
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
  const { target, done, progress } = clock;
  let time = minutes ? clockText(minutes * 60) : "Livre";
  let caption = "";
  if (running) {
    time = clock.time;
    if (paused) caption = "Leitura pausada. O tempo parado não conta.";
    else if (done) caption = `${session.target_minutes} min concluídos. Continue se quiser.`;
    else caption = target ? `Restantes de ${session.target_minutes} min` : "Leitura livre, sem tempo marcado";
  } else if (elsewhere) {
    time = clockText(0);
    caption = "Outra leitura está em andamento. Encerre-a para começar esta.";
  }
  // Meta de páginas da sessão: até que página ler, contando de onde a sessão começou.
  const total = current.book.total_pages;
  // Antes de começar: de onde a meta parte e quantas páginas ainda cabem no livro.
  const startPage = Number(current.pages_read) || 0;
  const pagesLeft = total ? Math.max(1, Math.min(MAX_PAGES, total - startPage)) : MAX_PAGES;
  const goalStart = Number(session?.start_page ?? current.pages_read) || 0;
  const goalPage = running && session.target_pages ? Math.min(goalStart + session.target_pages, total || Infinity) : null;
  const mode = elsewhere ? "blocked" : paused && running ? "paused" : done ? "done" : running ? "running" : "idle";
  const state = mode === "idle" ? "" : `is-${mode}`;
  const page = Number(current.pages_read) || null;
  const back = onBack || onDone;

  const tools = (
    <>
      <DictionaryDialog
        open={tool?.kind === "dictionary"}
        onClose={() => setTool(null)}
        book={current.book}
        page={page}
        initialWord={tool?.kind === "dictionary" ? tool.word : ""}
      />
      <TranslateDialog
        open={tool?.kind === "translate"}
        onClose={() => setTool(null)}
        book={current.book}
        page={page}
        initialText={tool?.kind === "translate" ? tool.text : ""}
      />
    </>
  );

  if (running && noting) {
    return (
      <section className={`qr rt ${state}`} aria-label={`Anotar durante a leitura de ${entry.book.title}`}>
        <p className="rt-mini" role="timer" aria-live="off">{time} · {caption}</p>
        <SessionNote entry={current} paused={paused} onClose={() => setNoting(false)} />
      </section>
    );
  }

  let dock;
  if (elsewhere) {
    dock = (
      <>
        <button type="button" className="rt-dock__btn" onClick={back}>Voltar</button>
        <button type="button" className="rt-dock__btn rt-dock__btn--main" disabled={saving} onClick={end}>Encerrar a outra leitura</button>
      </>
    );
  } else if (running) {
    dock = (
      <>
        <button type="button" className="rt-dock__btn" disabled={saving} onClick={() => run(paused ? resume : pause)}>
          {paused ? <PlayIcon /> : <PauseIcon />}
          {paused ? "Retomar" : "Pausar"}
        </button>
        <button type="button" className="rt-dock__btn rt-dock__btn--danger" disabled={saving} aria-haspopup="dialog" onClick={() => { setError(""); setDiscarding(true); }}>
          <TrashIcon />
          Descartar
        </button>
        <button type="button" className="rt-dock__btn rt-dock__btn--main" disabled={saving} onClick={end}>
          <StopIcon />
          {saving ? "Salvando…" : "Encerrar sessão"}
        </button>
      </>
    );
  } else {
    dock = (
      <>
        <button type="button" className="rt-dock__btn" onClick={back}>Voltar</button>
        <button type="button" className="rt-dock__btn rt-dock__btn--main" disabled={!loaded || saving} onClick={begin}>
          <PlayIcon />
          {saving ? "Começando…" : "Começar sessão"}
        </button>
      </>
    );
  }

  return (
    <section className={`qr rt rt--session ${state}`} aria-label={`Leitura de ${entry.book.title}`}>
      <div className="rt-face">
        <div className="rt-clock">
          <p className={`rt-time${time === "Livre" ? " is-word" : ""}`} role="timer" aria-live="off">{time}</p>
          <SessionDial mode={mode} progress={running ? (target ? progress : 1) : 0} />
        </div>
        {caption && (
          <p className="rt-caption">
            {running && !done && !paused && <i className="rt-pulse" aria-hidden="true" />}
            {caption}
          </p>
        )}
        {goalPage !== null && (
          <p className="rt-goal-line">
            Meta: {session.target_pages} {session.target_pages === 1 ? "página" : "páginas"}, até a pág. {goalPage}
          </p>
        )}
      </div>

      {!running && !elsewhere && (
        <div className="rt-setup">
          <StepperRow
            id={`${pageGoalId}-time`}
            icon={<ClockIcon />}
            label="Tempo de leitura"
            hint={minutes ? `Termina às ${endsAt(minutes)}` : "O relógio conta para cima"}
            value={minutes}
            onChange={setMinutes}
            step={5}
            max={MAX_MINUTES}
            unit="min"
            zeroLabel="Livre"
            stepName="minutos"
            disabled={!loaded || saving}
          />
          {!finished && (
            <StepperRow
              id={`${pageGoalId}-label`}
              icon={<TargetIcon />}
              label="Meta de páginas"
              hint={pageGoal ? `Até a pág. ${Math.min(startPage + pageGoal, total || Infinity)}` : "Opcional"}
              value={pageGoal}
              onChange={setPageGoal}
              step={1}
              max={pagesLeft}
              unit={pageGoal === 1 ? "pág." : "págs."}
              zeroLabel="Sem meta"
              stepName="página"
              disabled={!loaded || saving}
            />
          )}
        </div>
      )}

      {running && (
        <div className="rt-tools rt-tools--three" role="group" aria-label="Ferramentas de leitura">
          <button type="button" className="rt-tool" onClick={() => setNoting(true)}>
            <NoteIcon />
            Anotar
          </button>
          <button type="button" className="rt-tool" aria-haspopup="dialog" onClick={() => setTool({ kind: "dictionary", word: "" })}>
            <DictionaryIcon />
            Dicionário
          </button>
          <button type="button" className="rt-tool" aria-haspopup="dialog" onClick={() => setTool({ kind: "translate", text: "" })}>
            <TranslateIcon />
            Traduzir
          </button>
        </div>
      )}

      {error && <p className="rt-error" role="alert">{error}</p>}

      {createPortal(
        <div className={`rt-dock ${state}`} role="group" aria-label="Ações da sessão">
          <div className={`rt-dock__row${running ? " rt-dock__row--three" : ""}`}>{dock}</div>
        </div>,
        document.body,
      )}
      {tools}
      <Modal
        open={running && discarding}
        onClose={() => !saving && setDiscarding(false)}
        labelledBy={`${pageGoalId}-discard`}
        className="wt-modal--confirm"
      >
        <div className="wt-confirm">
          <span className="wt-confirm__icon" aria-hidden="true"><TrashIcon /></span>
          <h2 id={`${pageGoalId}-discard`}>Tem certeza de que deseja descartar essa sessão?</h2>
          <p>Sua sessão não será registrada no seu progresso.</p>
          {error && <p className="wt-saved is-error" role="alert">{error}</p>}
        </div>
        <footer className="wt-foot">
          <button type="button" className="wt-secondary" disabled={saving} onClick={() => setDiscarding(false)} autoFocus>Continuar lendo</button>
          <button type="button" className="wt-danger" disabled={saving} onClick={throwAway}>{saving ? "Descartando…" : "Descartar"}</button>
        </footer>
      </Modal>
    </section>
  );
}

/**
 * Medalhão da sessão: o anel enche com o tempo (cheio e respirando na leitura livre) e o ícone diz o estado:
 * livro fechado antes de começar, aberto durante a leitura, pausa, marca de meta cumprida.
 */
function SessionDial({ mode, progress }) {
  const radius = 46;
  const length = 2 * Math.PI * radius;
  return (
    <div className={`rt-dial is-${mode}`} aria-hidden="true">
      <svg viewBox="0 0 100 100">
        <circle className="rt-dial__track" cx="50" cy="50" r={radius} />
        <circle className="rt-dial__arc" cx="50" cy="50" r={radius} strokeDasharray={length} strokeDashoffset={length * (1 - progress)} />
      </svg>
      <span className="rt-dial__icon">
        {mode === "running" ? (
          <svg viewBox="0 0 48 48"><path d="M24 14c-5-3-11-3.6-17-2v22c6-1.6 12-1 17 2 5-3 11-3.6 17-2V12c-6-1.6-12-1-17 2Zm0 0v22" /></svg>
        ) : mode === "paused" ? (
          <svg viewBox="0 0 48 48"><path d="M18 13v22M30 13v22" /></svg>
        ) : mode === "done" ? (
          <svg viewBox="0 0 48 48"><path d="m13 25 7 7 15-16" /></svg>
        ) : mode === "blocked" ? (
          <svg viewBox="0 0 48 48"><path d="M24 12a12 12 0 1 0 0 24 12 12 0 0 0 0-24ZM15.5 32.5l17-17" /></svg>
        ) : (
          <svg viewBox="0 0 48 48"><path d="M13 9h19a3 3 0 0 1 3 3v27H16a3 3 0 0 1-3-3V9Zm0 27a3 3 0 0 1 3-3h19M27 9v12l-3.5-2.5L20 21V9" /></svg>
        )}
      </span>
    </div>
  );
}

const PlayIcon = () => (
  <svg className="rt-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5-10-6.5Z" fill="currentColor" stroke="none" /></svg>
);
const PauseIcon = () => (
  <svg className="rt-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12" /></svg>
);
const StopIcon = () => (
  <svg className="rt-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none" /></svg>
);
const TrashIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10 10.5v6M14 10.5v6" /></svg>
);
/**
 * Um número da sessão (minutos ou páginas) escolhido pela pessoa: − e + (segurar acelera), ou digitar direto no
 * número. Zero quer dizer sem limite ("Livre", "Sem meta"). Embaixo do título, o que esse número significa.
 */
function StepperRow({ id, icon, label, hint, value, onChange, step, max, unit, zeroLabel, stepName, disabled }) {
  const [draft, setDraft] = useState(null);
  const timer = useRef(null);
  const clamp = (number) => Math.min(max, Math.max(0, number));
  // Passo "redondo": de 23, o + vai a 25 e o − a 20.
  const bump = (direction) =>
    onChange((currentValue) => clamp(direction > 0 ? Math.floor(currentValue / step) * step + step : Math.ceil(currentValue / step) * step - step));
  const stopRepeat = () => {
    window.clearTimeout(timer.current);
    window.clearInterval(timer.current);
    timer.current = null;
  };
  const startRepeat = (direction) => {
    stopRepeat();
    bump(direction);
    timer.current = window.setTimeout(() => {
      timer.current = window.setInterval(() => bump(direction), 70);
    }, 380);
  };
  useEffect(() => stopRepeat, []);

  const commit = () => {
    if (draft === null) return;
    onChange(clamp(Number.parseInt(draft, 10) || 0));
    setDraft(null);
  };
  const shown = draft ?? (value ? String(value) : zeroLabel);
  const button = (direction, text, glyph) => (
    <button
      type="button"
      className="rt-step__btn"
      aria-label={`${text} ${step} ${stepName}`}
      disabled={disabled || (direction < 0 ? value <= 0 : value >= max)}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        startRepeat(direction);
      }}
      onPointerUp={stopRepeat}
      onPointerLeave={stopRepeat}
      onPointerCancel={stopRepeat}
      // Pelo teclado (Enter, espaço) não há ponteiro: um passo por toque.
      onClick={(event) => event.detail === 0 && bump(direction)}
    >
      {glyph}
    </button>
  );

  return (
    <div className="rt-setup__row" role="group" aria-labelledby={id}>
      <div className="rt-setup__text">
        <span className="rt-setup__label" id={id}>{icon}{label}</span>
        <span className="rt-setup__hint" id={`${id}-hint`} aria-live="polite">{hint}</span>
      </div>
      <div className="rt-step">
        {button(-1, "Menos", "−")}
        <label className={`rt-step__value${!value && draft === null ? " is-zero" : ""}`}>
          <input
            type="text"
            inputMode="numeric"
            aria-label={label}
            aria-describedby={`${id}-hint`}
            value={shown}
            disabled={disabled}
            style={{ width: `${Math.max(2, shown.length) + 0.4}ch` }}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setDraft(event.target.value.replace(/\D/g, "").slice(0, 4))}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                setDraft(null);
                bump(event.key === "ArrowUp" ? 1 : -1);
              }
            }}
          />
          {(value > 0 || draft !== null) && <span className="rt-step__unit">{unit}</span>}
        </label>
        {button(1, "Mais", "+")}
      </div>
    </div>
  );
}

/** Hora em que a leitura termina, se começar agora: 23:40. */
function endsAt(minutes) {
  return new Date(Date.now() + minutes * 60000).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

const ClockIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
);
const TargetIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="0.8" /></svg>
);
const NoteIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19h4l10-10-4-4L5 15v4ZM13 7l4 4" /></svg>
);

/**
 * Ideia, citação ou verso anotado no meio da sessão, sem parar o tempo. Vai para Anotações, ligada ao livro e à página.
 * O campo tem o microfone do ditado, para falar em vez de digitar.
 */
function SessionNote({ entry, paused, onClose }) {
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
          autoFocus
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
