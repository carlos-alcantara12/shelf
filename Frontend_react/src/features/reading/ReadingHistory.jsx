import { useCallback, useEffect, useState } from "react";
import { useLibrary } from "@/app/LibraryContext";
import { apiRequest } from "@/lib/api";
import RatingInput from "./RatingInput";
import "./reading-history.css";

const number = (value) => Number(value).toLocaleString("pt-BR");
const today = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-DD no fuso local
const dayOf = (iso) => new Date(iso).toLocaleDateString("sv-SE");
const longDay = (iso) => new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" });
const READING_LABEL = { READING: "Lendo", PAUSED: "Pausada", ABANDONED: "Abandonada", READ: "Lida" };
const list = (data) => (Array.isArray(data) ? data : data?.results || []);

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

/** Um registro do diário: dia e páginas (ou minutos), editáveis; apagar pede confirmação na própria linha. */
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

  const unit = item.kind === "pages" ? "pág." : "min";
  const field = item.kind === "pages" ? "pages" : "minutes";
  const original = item.kind === "pages" ? item.pages : item.minutes;
  return (
    <li className="rh-log__item">
      <input type="date" aria-label="Dia" value={day} max={today()} onChange={(event) => setDay(event.target.value)} onBlur={() => day !== dayOf(item.at) && send({ recorded_on: day })} />
      {item.finished ? (
        <span className="rh-log__what">Terminou o livro{item.pages ? ` · +${number(item.pages)} pág.` : ""}</span>
      ) : (
        <span className="rh-log__what">
          {item.kind === "pages" ? "+" : ""}
          <input
            type="number"
            inputMode="numeric"
            min={item.kind === "pages" ? 0 : 1}
            aria-label={item.kind === "pages" ? "Páginas lidas" : "Minutos de leitura"}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            onBlur={() => Number(amount) !== original && send({ [field]: Number.parseInt(amount, 10) || 0 })}
          />
          {unit}
          {item.kind === "session" && <small>{item.pages ? ` · ${number(item.pages)} pág.` : " · cronômetro"}</small>}
        </span>
      )}
      {!item.finished && (confirming ? (
        <span className="rh-log__confirm">
          <button type="button" className="rh-link rh-link--danger" onClick={() => send(null, "DELETE")}>Apagar</button>
          <button type="button" className="rh-link" onClick={() => setConfirming(false)}>Manter</button>
        </span>
      ) : (
        <button type="button" className="rh-log__delete" aria-label={`Apagar o registro de ${longDay(item.at)}`} onClick={() => setConfirming(true)}>×</button>
      ))}
      {error && <p className="rh-state" role="alert">{error}</p>}
    </li>
  );
}

/**
 * Histórico de um livro: cada leitura (datas, nota, impressões) e o diário de registros, que o leitor corrige
 * e apaga. Sequência de dias, metas e gráficos são recalculados a partir do diário.
 */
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

export default function ReadingHistory({ entry, onDone }) {
  const { reload } = useLibrary();
  const [readings, setReadings] = useState(null);
  const [log, setLog] = useState(null);
  const [error, setError] = useState("");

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

  const ordered = readings ? [...readings].sort((a, b) => a.started_on.localeCompare(b.started_on) || a.id - b.id) : [];
  return (
    <section className="rh" aria-label={`Histórico de ${entry.book.title}`}>
      <header className="rh-head">
        <h3>Histórico</h3>
        <button type="button" className="rh-link" onClick={onDone}>Fechar</button>
      </header>
      <EditionPages entry={entry} />
      {error && <p className="rh-state" role="alert">{error}</p>}
      {readings === null && !error && <p className="rh-muted" role="status">Carregando…</p>}

      {readings && (
        ordered.length ? (
          <ol className="rh-readings">
            {ordered.map((reading, index) => (
              <ReadingCard key={reading.id} reading={reading} number={index + 1} onSaved={(saved) => setReadings((current) => current.map((item) => (item.id === saved.id ? saved : item)))} />
            )).reverse()}
          </ol>
        ) : (
          <p className="rh-muted">Este livro ainda não foi começado.</p>
        )
      )}

      {log && (
        <>
          <h4 className="rh-subtitle">Diário</h4>
          {log.length ? (
            <ul className="rh-log">
              {log.map((item) => <LogItem key={`${item.kind}-${item.id}-${item.at}`} item={item} onChanged={changed} />)}
            </ul>
          ) : (
            <p className="rh-muted">Nenhum registro ainda. Páginas e sessões aparecem aqui.</p>
          )}
        </>
      )}
    </section>
  );
}
