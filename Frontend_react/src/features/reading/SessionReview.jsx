import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import BookCover from "@/components/BookCover";
import { useAuth } from "@/app/AuthContext";
import { useLibrary } from "@/app/LibraryContext";
import { useReadingSession } from "@/app/ReadingSessionContext";
import { useToast } from "@/app/ToastContext";
import { todayIndex } from "@/features/progress/days";
import { sessionTime } from "@/features/progress/format";
import { nextRankFor, nextRankText, statsFromSummary, takeNewAchievements } from "@/lib/achievements";
import { apiRequest } from "@/lib/api";
import { shareNotice, shareText } from "@/lib/share";
import { announceFinished } from "./FinishBook";
import "./session-review.css";

const number = (value) => Number(value).toLocaleString("pt-BR");
const plural = (value, one, many) => `${number(value)} ${value === 1 ? one : many}`;

/**
 * Fim de sessão, em dois passos, para qualquer tela que encerrou a leitura:
 * 1. Em que página parou: número com − e +, e a régua do livro com o trecho desta sessão;
 * 2. Depois de salvar: páginas, tempo e ritmo desta sessão, o avanço no livro e a meta de hoje.
 */
export default function SessionReview() {
  const { review, closeReview, discard } = useReadingSession();
  if (!review) return null;
  return <SessionReviewDialog key={review.id} session={review} onClose={closeReview} onDiscard={() => discard(review.id)} />;
}

function SessionReviewDialog({ session, onClose, onDiscard }) {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const { username } = useAuth();
  const { entries, syncEntry } = useLibrary();
  const entry = entries.find((item) => item.book.id === session.book);
  const current = Number(entry?.pages_read) || 0;
  const startPage = Math.min(session.start_page ?? current, current);
  const total = entry?.book.total_pages || null;
  const [value, setValue] = useState(String(current));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(null);
  const titleId = useId();
  const previewId = useId();

  useEffect(() => {
    // Captura no window: o Esc fecha só o resumo, não o diálogo do livro que pode estar por baixo.
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const typed = Number.parseInt(value, 10);
  const page = Number.isFinite(typed) ? typed : null;
  const valid = page !== null && page >= 0 && (!total || page <= total);
  const sessionPages = valid ? Math.max(0, page - startPage) : 0;
  const finished = valid && total && page === total && entry?.status !== "READ";
  const max = total || Math.max(current + 100, 100);

  const setPage = (next) => {
    setValue(String(Math.max(0, total ? Math.min(total, next) : next)));
    setError("");
  };

  async function save(event) {
    event.preventDefault();
    if (!valid) {
      setError(total ? `Use uma página de 0 a ${number(total)}.` : "Informe a página em que você parou.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      let updated = entry;
      if (page !== current) {
        const body = total && page === total ? { pages_read: page, status: "READ" } : { pages_read: page };
        updated = await apiRequest(`/library/${entry.id}/`, { method: "PATCH", body: JSON.stringify(body) });
        syncEntry(updated);
      }
      await apiRequest(`/reading-sessions/${session.id}/`, { method: "PATCH", body: JSON.stringify({ end_page: page }) });
      // Contexto do dia para o resumo; se falhar, o resumo sai sem a meta.
      const [week, goal, summary] = await Promise.all([
        apiRequest("/reading-stats/?period=week").catch(() => null),
        apiRequest("/reading-goal/").catch(() => null),
        apiRequest("/reading-stats/?summary=1").catch(() => null),
      ]);
      // Recompensa pelo tempo lido: conquistas novas desta sessão e o que falta para a próxima patente.
      const stats = summary ? statsFromSummary(summary) : null;
      const reward = stats ? { fresh: takeNewAchievements(username, stats), next: nextRankFor(stats) } : null;
      setSaved({
        page,
        pages: sessionPages,
        finished: updated?.status === "READ" && entry.status !== "READ",
        entryId: entry.id,
        book: { title: entry.book.title, author: entry.book.author },
        week,
        goal,
        reward,
      });
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  // Descartar no fim, como "Descartar atividade" nos apps de corrida: encerrou sem querer, o tempo não conta.
  async function throwAway() {
    setSaving(true);
    setError("");
    try {
      await onDiscard();
      notify({ title: "Sessão descartada", description: "Esse tempo não entrou na sua leitura. As anotações ficaram." });
    } catch (discardError) {
      setError(discardError.message);
      setSaving(false);
    }
  }

  const title = entry?.book.title || "seu livro";
  const percent = (pageNumber) => (total ? Math.round((pageNumber / total) * 100) : null);

  // Portal no <body>: o diálogo do livro também é um portal, e o resumo precisa ficar por cima dele.
  return createPortal((
    <div className="sr-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <section className="sr" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <button type="button" className="sr-close" aria-label="Fechar" onClick={onClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>

        <header className="sr-head">
          {entry && (
            <div className="sr-cover" aria-hidden="true">
              {entry.book.cover_url ? <BookCover url={entry.book.cover_url} alt="" /> : <span>{title.slice(0, 1)}</span>}
            </div>
          )}
          <div>
            <h2 id={titleId} className="sr-title">
              {saved ? (saved.finished ? <>Você terminou <em>{title}</em>!</> : <>Mais um trecho de <em>{title}</em>.</>) : <>Até onde você <em>chegou</em>?</>}
            </h2>
            {!saved && <p className="sr-sub"><strong>{sessionTime(session.duration_seconds)}</strong> de leitura</p>}
          </div>
        </header>

        {!entry ? (
          <div className="sr-actions">
            <button type="button" className="sr-btn sr-btn--solid" onClick={onClose}>Fechar</button>
          </div>
        ) : saved ? (
          <SavedSummary saved={saved} session={session} total={total} percent={percent} onClose={onClose} onReport={() => { onClose(); navigate("/progresso"); }} />
        ) : (
          <form className="sr-form" onSubmit={save}>
            <label className="sr-sr-only" htmlFor={`${previewId}-page`}>Página em que parei</label>
            <div className="sr-stepper">
              <button type="button" aria-label="Uma página a menos" onClick={() => setPage((page ?? current) - 1)}>−</button>
              <span className="sr-stepper__field">
                <input
                  id={`${previewId}-page`}
                  autoFocus
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={total || undefined}
                  value={value}
                  onChange={(event) => { setValue(event.target.value); setError(""); }}
                  aria-describedby={previewId}
                />
                {total ? <small>de {number(total)}</small> : null}
              </span>
              <button type="button" aria-label="Uma página a mais" onClick={() => setPage((page ?? current) + 1)}>+</button>
            </div>

            {/* Régua do livro: onde a sessão começou, até onde foi (o trecho desta sessão em destaque). */}
            <div className="sr-ruler" style={{ "--from": `${(startPage / max) * 100}%`, "--to": `${((valid ? page : startPage) / max) * 100}%` }}>
              <span className="sr-ruler__track" aria-hidden="true"><i /></span>
              <input type="range" min={0} max={max} value={valid ? page : startPage} aria-label="Arraste até a página em que parou" onChange={(event) => setPage(Number(event.target.value))} />
            </div>

            <p id={previewId} className="sr-preview" aria-live="polite">
              {!valid ? "\u00a0" : sessionPages > 0
                ? <><strong>{plural(sessionPages, "página", "páginas")}</strong> nesta sessão</>
                : page < startPage ? `Corrige para a pág. ${number(page)}` : "Nenhuma página nova nesta sessão"}
              {valid && session.target_pages ? <span className="sr-preview__goal"> · meta de {plural(session.target_pages, "página", "páginas")}{sessionPages >= session.target_pages ? " batida" : ""}</span> : null}
              {finished && <span className="sr-preview__end"> Última página: o livro vai para "lidos".</span>}
            </p>

            {error && <p className="sr-error" role="alert">{error}</p>}
            {confirmDiscard ? (
              <div className="sr-discard" role="group" aria-label="Confirmar descarte">
                <p><strong>Descartar esta sessão?</strong> O tempo não entra na sua leitura.</p>
                <div className="sr-actions">
                  <button type="button" className="sr-btn" onClick={() => setConfirmDiscard(false)} disabled={saving}>Voltar</button>
                  <button type="button" className="sr-btn sr-btn--danger" onClick={throwAway} disabled={saving}>{saving ? "Descartando…" : "Descartar"}</button>
                </div>
              </div>
            ) : (
              <div className="sr-actions">
                <button type="button" className="sr-link sr-link--discard" onClick={() => setConfirmDiscard(true)} disabled={saving}>Descartar sessão</button>
                <button type="button" className="sr-btn" onClick={onClose} disabled={saving}>Agora não</button>
                <button type="submit" className="sr-btn sr-btn--solid" disabled={saving}>{saving ? "Salvando…" : "Salvar sessão"}</button>
              </div>
            )}
          </form>
        )}
      </section>
    </div>
  ), document.body);
}

/** Texto para compartilhar uma sessão: livro, tempo, páginas, meta, conquista nova e sequência. */
function sessionShareText({ saved, session, total, streak }) {
  const { title, author } = saved.book;
  const lines = [`Li ${sessionTime(session.duration_seconds)} de ${title}${author ? `, de ${author}` : ""}.`];
  if (saved.finished) lines.push("Terminei o livro!");
  else if (saved.pages > 0) lines.push(`+${plural(saved.pages, "página", "páginas")}${total ? `, agora na pág. ${number(saved.page)} de ${number(total)}` : ""}.`);
  if (session.target_pages) {
    lines.push(saved.pages >= session.target_pages ? `Meta da sessão batida: ${plural(session.target_pages, "página", "páginas")}.` : `Meta da sessão: ${number(saved.pages)} de ${plural(session.target_pages, "página", "páginas")}.`);
  }
  if (saved.reward?.fresh.length) lines.push(`Nova conquista: ${saved.reward.fresh.map((item) => item.label).join(", ")}.`);
  if (streak > 1) lines.push(`${streak} dias seguidos lendo.`);
  lines.push("Registrado no Shelf.");
  return lines.join("\n");
}

function SavedSummary({ saved, session, total, percent, onClose: close, onReport: report }) {
  // Terminou o livro nesta sessão: ao sair do resumo, abre a tela de fim de livro.
  const finish = () => saved.finished && saved.entryId && announceFinished(saved.entryId);
  const onClose = () => { close(); finish(); };
  const onReport = () => { report(); finish(); };
  const pace = saved.pages > 0 && session.duration_seconds >= 60 ? Math.round((saved.pages * 3600) / session.duration_seconds) : null;
  const goal = saved.goal;
  const today = saved.week?.buckets?.[todayIndex()];
  const byPages = goal?.goal_unit === "PAGES";
  const target = goal ? (byPages ? goal.target_pages : goal.target_minutes) : 0;
  const done = today ? (byPages ? today.pages : today.minutes) : 0;
  const goalPercent = target ? Math.min(100, Math.round((done / target) * 100)) : 0;
  const unit = byPages ? ["página", "páginas"] : ["minuto", "minutos"];
  const streak = saved.week?.streak?.current || 0;
  const pageGoal = session.target_pages || 0;
  const { notify } = useToast();

  async function share() {
    const result = await shareText({ title: `Leitura de ${saved.book.title}`, text: sessionShareText({ saved, session, total, streak }) });
    const notice = shareNotice(result);
    if (notice) notify(notice);
  }

  return (
    <div className="sr-saved">
      <dl className="sr-tiles">
        <div><dt>Páginas</dt><dd>{saved.pages > 0 ? `+${number(saved.pages)}` : "0"}</dd></div>
        <div><dt>Tempo</dt><dd>{sessionTime(session.duration_seconds)}</dd></div>
        <div><dt>Ritmo</dt><dd>{pace ? <>{number(pace)}<small> pág/h</small></> : "—"}</dd></div>
      </dl>

      {total ? (
        <div className="sr-progress">
          <div className="sr-bar" role="progressbar" aria-label="Progresso no livro" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(saved.page)}>
            <i style={{ width: `${percent(saved.page)}%` }} />
          </div>
          <span>pág. {number(saved.page)} de {number(total)}</span>
        </div>
      ) : null}

      {target > 0 && today && (
        <div className={`sr-goal${goalPercent >= 100 ? " is-met" : ""}`}>
          <div className="sr-goal__ring" style={{ "--p": goalPercent }} aria-hidden="true"><span>{goalPercent}%</span></div>
          <p>
            <strong>{goalPercent >= 100 ? "Meta de hoje batida." : `Faltam ${plural(target - done, unit[0], unit[1])} para a meta de hoje.`}</strong>
            <span>{number(done)} de {plural(target, unit[0], unit[1])} hoje{streak > 1 ? ` · ${streak} dias seguidos lendo` : ""}</span>
          </p>
        </div>
      )}

      {pageGoal > 0 && (
        <p className={`sr-pagegoal${saved.pages >= pageGoal ? " is-met" : ""}`}>
          {saved.pages >= pageGoal
            ? <><strong>Meta da sessão batida:</strong> {number(saved.pages)} de {plural(pageGoal, "página", "páginas")}.</>
            : <><strong>Meta da sessão:</strong> {number(saved.pages)} de {plural(pageGoal, "página", "páginas")}.</>}
        </p>
      )}

      {saved.reward?.fresh.length > 0 ? (
        <div className="sr-reward is-new" role="status">
          <span className="sr-reward__seal" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m7 12.5 3.2 3.2L17 9" /></svg></span>
          <p>
            <strong>{saved.reward.fresh.length === 1 ? "Nova conquista" : "Novas conquistas"}: {saved.reward.fresh.map((item) => item.label).join(", ")}.</strong>
            {saved.reward.next && <span>Rumo a {saved.reward.next.name}: {nextRankText(saved.reward.next)}.</span>}
          </p>
        </div>
      ) : saved.reward?.next ? (
        <p className="sr-reward">Rumo a <strong>{saved.reward.next.name}</strong>: {nextRankText(saved.reward.next)}.</p>
      ) : null}

      <button type="button" className="sr-share" onClick={share}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4" /><path d="M6 12v7h12v-7" /></svg>
        Compartilhar esta leitura
      </button>

      <div className="sr-actions">
        <button type="button" className="sr-btn" onClick={onReport}>Ver relatório</button>
        <button type="button" className="sr-btn sr-btn--solid" autoFocus onClick={onClose}>Concluir</button>
      </div>
    </div>
  );
}
