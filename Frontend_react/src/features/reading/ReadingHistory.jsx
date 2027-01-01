import { useCallback, useEffect, useId, useState } from "react";
import { useLibrary } from "@/app/LibraryContext";
import { apiRequest } from "@/lib/api";
import { hdCover } from "@/lib/books";
import RatingInput from "./RatingInput";
import { Modal } from "./WordTools";
import "./reading-history.css";

const number = (value) => Number(value).toLocaleString("pt-BR");
const today = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-DD no fuso local
const dayOf = (iso) => new Date(iso).toLocaleDateString("sv-SE");
const longDay = (iso) => new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" });
const monthOf = (iso) => new Date(iso).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
const READING_LABEL = { READING: "Lendo", PAUSED: "Pausada", ABANDONED: "Abandonada", READ: "Lida" };
const list = (data) => (Array.isArray(data) ? data : data?.results || []);

/** 95 min → "1 h 35 min". */
function duration(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** Uma leitura: datas, nota e impressões, salvas ao sair de cada campo. */
function ReadingCard({ reading, number: ordinal, onSaved }) {
  const [draft, setDraft] = useState({ started_on: reading.started_on, finished_on: reading.finished_on || "", rating: reading.rating, thoughts: reading.thoughts });
  const [state, setState] = useState("");
  const open = !reading.finished_on;

  async function save(patch) {
    setState("saving");
    try {
      const saved = await apiRequest(`/readings/${reading.id}/`, { method: "PATCH", body: JSON.stringify(patch) });
      onSaved(saved);
      setState("saved");
    } catch (error) {
      setState(error.message);
    }
  }

  const label = `${ordinal}ª leitura`;
  return (
    <li className={`rh-reading is-${reading.status.toLowerCase()}`}>
      <p className="rh-reading__head">
        <strong>{label}</strong>
        <span className="rh-chip">{READING_LABEL[reading.status]}</span>
      </p>
      <div className="rh-dates">
        <label>
          <span>Começou</span>
          <input type="date" value={draft.started_on} max={draft.finished_on || today()} onChange={(event) => setDraft({ ...draft, started_on: event.target.value })} onBlur={() => draft.started_on !== reading.started_on && save({ started_on: draft.started_on })} />
        </label>
        {open ? (
          <p className="rh-dates__open">Em andamento</p>
        ) : (
          <label>
            <span>Terminou</span>
            <input type="date" value={draft.finished_on} min={draft.started_on} max={today()} onChange={(event) => setDraft({ ...draft, finished_on: event.target.value })} onBlur={() => draft.finished_on !== reading.finished_on && save({ finished_on: draft.finished_on })} />
          </label>
        )}
      </div>
      {!open && (
        <>
          <RatingInput value={draft.rating} label={`Nota da ${label}`} onChange={(rating) => { setDraft({ ...draft, rating }); save({ rating }); }} />
          <label className="rh-thoughts">
            <span>Impressões</span>
            <textarea rows={2} maxLength={4000} placeholder="O que ficou deste livro?" value={draft.thoughts} onChange={(event) => setDraft({ ...draft, thoughts: event.target.value })} onBlur={() => draft.thoughts !== reading.thoughts && save({ thoughts: draft.thoughts })} />
          </label>
        </>
      )}
      <p className="rh-state" role={state && state !== "saving" && state !== "saved" ? "alert" : "status"}>
        {state === "saving" ? "Salvando…" : state === "saved" ? "Salvo" : state}
      </p>
    </li>
  );
}

const PagesIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5Zm0 0v13" /></svg>
);
const TimerIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="7.5" /><path d="M12 9.5V13l2.5 1.5M10 3h4" /></svg>
);
const FlagIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 21V4.5M5.5 4.5h11l-2 4 2 4h-11" /></svg>
);

/** Um registro do diário: ícone do tipo, dia e páginas (ou minutos), editáveis; apagar pede confirmação na própria linha. */
function LogItem({ item, onChanged }) {
  const [day, setDay] = useState(dayOf(item.at));
  const [amount, setAmount] = useState(String(item.kind === "pages" ? item.pages : item.minutes));
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const url = `/reading-log/${item.kind}/${item.id}/`;

  async function send(body, method = "PATCH") {
    setError("");
    try {
      await apiRequest(url, { method, body: body ? JSON.stringify(body) : undefined });
      onChanged();
    } catch (sendError) {
      setError(sendError.message);
    }
  }

  const isPages = item.kind === "pages";
  const field = isPages ? "pages" : "minutes";
  const original = isPages ? item.pages : item.minutes;
  const kindLabel = item.finished ? "Terminou o livro" : isPages ? "Páginas registradas" : "Sessão cronometrada";
  return (
    <li className={`rh-log__item is-${item.finished ? "finished" : item.kind}`}>
      <span className="rh-log__icon" title={kindLabel}>{item.finished ? <FlagIcon /> : isPages ? <PagesIcon /> : <TimerIcon />}</span>
      <div className="rh-log__body">
        <span className="rh-log__kind">{kindLabel}</span>
        {item.finished ? (
          <span className="rh-log__what">{item.pages ? `+${number(item.pages)} pág.` : "Livro concluído"}</span>
        ) : (
          <span className="rh-log__what">
            {isPages && "+"}
            <input
              type="number"
              inputMode="numeric"
              min={isPages ? 0 : 1}
              aria-label={isPages ? "Páginas lidas" : "Minutos de leitura"}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              onBlur={() => Number(amount) !== original && send({ [field]: Number.parseInt(amount, 10) || 0 })}
            />
            {isPages ? "pág." : "min"}
            {item.kind === "session" && item.pages ? <small> · {number(item.pages)} pág.</small> : null}
          </span>
        )}
      </div>
      <input className="rh-log__day" type="date" aria-label="Dia" value={day} max={today()} onChange={(event) => setDay(event.target.value)} onBlur={() => day !== dayOf(item.at) && send({ recorded_on: day })} />
      {!item.finished && (confirming ? (
        <span className="rh-log__confirm">
          <button type="button" className="rh-link rh-link--danger" onClick={() => send(null, "DELETE")}>Apagar</button>
          <button type="button" className="rh-link" onClick={() => setConfirming(false)}>Manter</button>
        </span>
      ) : (
        <button type="button" className="rh-log__delete" aria-label={`Apagar o registro de ${longDay(item.at)}`} onClick={() => setConfirming(true)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5" /></svg>
        </button>
      ))}
      {error && <p className="rh-state" role="alert">{error}</p>}
    </li>
  );
}

/** Total de páginas da edição do leitor: corrige o do catálogo só para ele. */
function EditionPages({ entry }) {
  const { syncEntry } = useLibrary();
  const total = Number(entry.book.total_pages) || 0;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(total ? String(total) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(event) {
    event.preventDefault();
    const pages = Number.parseInt(value, 10);
    if (!Number.isFinite(pages) || pages < 1 || pages > 20000) {
      setError("Use um total de 1 a 20.000 páginas.");
      return;
    }
    if (pages < Number(entry.pages_read)) {
      setError(`Você já está na página ${entry.pages_read}; o total não pode ser menor.`);
      return;
    }
    setSaving(true);
    setError("");
    try {
      syncEntry(await apiRequest(`/library/${entry.id}/`, { method: "PATCH", body: JSON.stringify({ page_count: pages }) }));
      setEditing(false);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <p className="rh-edition">
        {total ? `Sua edição tem ${total.toLocaleString("pt-BR")} páginas` : "Número de páginas não informado"}
        <button type="button" className="rh-link" onClick={() => setEditing(true)}>{total ? "Corrigir" : "Informar"}</button>
      </p>
    );
  }
  return (
    <form className="rh-edition" onSubmit={save}>
      <label>
        Sua edição tem
        <input type="number" inputMode="numeric" min={1} max={20000} autoFocus value={value} onChange={(event) => setValue(event.target.value)} />
        páginas
      </label>
      <button type="submit" className="rh-link" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</button>
      <button type="button" className="rh-link" onClick={() => setEditing(false)}>Cancelar</button>
      {error && <p className="rh-state" role="alert">{error}</p>}
    </form>
  );
}

/** Conteúdo do modal: carrega leituras e diário ao abrir. */
function HistoryBody({ entry, titleId, onClose }) {
  const { reload } = useLibrary();
  const [readings, setReadings] = useState(null);
  const [log, setLog] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("log");

  const load = useCallback(() => {
    Promise.all([apiRequest(`/readings/?entry=${entry.id}`), apiRequest(`/library/${entry.id}/log/`)])
      .then(([readingData, logData]) => {
        setReadings(list(readingData));
        setLog(logData.items);
      })
      .catch((loadError) => setError(loadError.message));
  }, [entry.id]);

  useEffect(() => {
    load();
  }, [load]);

  const changed = () => {
    load();
    reload();
  };

  const { book } = entry;
  const total = Number(book.total_pages) || 0;
  const read = Number(entry.pages_read) || 0;
  const percent = total ? Math.min(100, Math.round((read / total) * 100)) : null;
  const sessions = log ? log.filter((item) => item.kind === "session") : [];
  const minutes = sessions.reduce((sum, item) => sum + (item.minutes || 0), 0);
  const ordered = readings ? [...readings].sort((a, b) => a.started_on.localeCompare(b.started_on) || a.id - b.id) : [];
  // Diário agrupado por mês, do mais novo para o mais antigo (a API já manda nessa ordem).
  const months = [];
  for (const item of log || []) {
    const label = monthOf(item.at);
    if (months.at(-1)?.label !== label) months.push({ label, items: [] });
    months.at(-1).items.push(item);
  }

  return (
    <>
      <header className="rh-modal__head">
        <span className="rh-cover" aria-hidden="true">
          {book.cover_url ? <img src={hdCover(book.cover_url)} alt="" /> : <span>{book.title.slice(0, 1)}</span>}
        </span>
        <div className="rh-modal__title">
          <h2 id={titleId}>Histórico</h2>
          <p>{book.title}{book.author ? ` · ${book.author}` : ""}</p>
        </div>
        <button type="button" className="wt-close" aria-label="Fechar" onClick={onClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </header>

      <div className="rh-modal__scroll">
        <dl className="rh-stats">
          <div>
            <dt>Progresso</dt>
            <dd>{percent === null ? `${number(read)} pág.` : `${percent}%`}</dd>
            <small>{total ? `pág. ${number(read)} de ${number(total)}` : "total não informado"}</small>
          </div>
          <div>
            <dt>Tempo lendo</dt>
            <dd>{log ? duration(minutes) : "—"}</dd>
            <small>no cronômetro</small>
          </div>
          <div>
            <dt>Sessões</dt>
            <dd>{log ? number(sessions.length) : "—"}</dd>
            <small>{readings ? `${ordered.length} ${ordered.length === 1 ? "leitura" : "leituras"}` : " "}</small>
          </div>
        </dl>
        <EditionPages entry={entry} />

        <div className="rh-tabs" role="tablist" aria-label="Partes do histórico">
          <button type="button" role="tab" aria-selected={tab === "log"} className={tab === "log" ? "is-on" : ""} onClick={() => setTab("log")}>
            Diário{log ? <span>{log.length}</span> : null}
          </button>
          <button type="button" role="tab" aria-selected={tab === "readings"} className={tab === "readings" ? "is-on" : ""} onClick={() => setTab("readings")}>
            Leituras{readings ? <span>{ordered.length}</span> : null}
          </button>
        </div>

        {error && <p className="rh-state" role="alert">{error}</p>}
        {(readings === null || log === null) && !error && <p className="rh-muted" role="status">Carregando…</p>}

        {tab === "log" && log && (
          months.length ? (
            months.map((month) => (
              <section key={month.label} className="rh-month" aria-label={month.label}>
                <h3>{month.label}</h3>
                <ul className="rh-log">
                  {month.items.map((item) => <LogItem key={`${item.kind}-${item.id}-${item.at}`} item={item} onChanged={changed} />)}
                </ul>
              </section>
            ))
          ) : (
            <p className="rh-empty">Nenhum registro ainda. As sessões e as páginas que você registrar aparecem aqui.</p>
          )
        )}

        {tab === "readings" && readings && (
          ordered.length ? (
            <ol className="rh-readings">
              {ordered.map((reading, index) => (
                <ReadingCard key={reading.id} reading={reading} number={index + 1} onSaved={(saved) => setReadings((current) => current.map((item) => (item.id === saved.id ? saved : item)))} />
              )).reverse()}
            </ol>
          ) : (
            <p className="rh-empty">Este livro ainda não foi começado.</p>
          )
        )}
      </div>

      <footer className="wt-foot">
        <button type="button" className="wt-primary" onClick={onClose}>Fechar</button>
      </footer>
    </>
  );
}

/**
 * Histórico de um livro num modal: progresso, tempo e sessões no topo; o diário de registros (agrupado por mês,
 * que o leitor corrige e apaga) e cada leitura (datas, nota, impressões) em abas. Sequência de dias, metas e
 * gráficos são recalculados a partir do diário.
 */
export default function ReadingHistory({ entry, open, onClose }) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={onClose} labelledBy={titleId} className="wt-modal--history">
      <HistoryBody entry={entry} titleId={titleId} onClose={onClose} />
    </Modal>
  );
}
