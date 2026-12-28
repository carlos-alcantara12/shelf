import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import GoalForm from "@/features/progress/GoalForm";
import MonthCalendar from "@/features/progress/MonthCalendar";
import PeriodBars from "@/features/progress/PeriodBars";
import TrackedBooks from "@/features/progress/TrackedBooks";
import { dailyGoal, hasReading, metGoal } from "@/features/progress/days";
import { durationText } from "@/features/progress/format";
import { useLibrary } from "@/app/LibraryContext";
import { useToast } from "@/app/ToastContext";
import { drawWeekCard, shareOrDownload } from "@/features/progress/weekCard";
import { addBookToLibrary } from "@/lib/addBook";
import { apiRequest } from "@/lib/api";
import { detailsBody } from "@/features/reading/PageLogForm";
import { announceFinished } from "@/features/reading/FinishBook";
import "./progress.css";

const number = (value) => Number(value).toLocaleString("pt-BR");
const amount = (value, one, many) => `${number(value)} ${value === 1 ? one : many}`;

/*
 * Relatório de leitura, no modelo "período → números → gráfico → calendário → livros", com a meta ao lado.
 * 1. Semana, mês ou ano, com navegação para os períodos anteriores;
 * 2. Quatro números (dias ativos, tempo, páginas, anotações), comparados ao mesmo trecho do período anterior;
 * 3. Tempo ou páginas por dia (por mês, no ano), com a linha da meta diária;
 * 4. O mês em calendário (meta batida / leu / hoje), os livros do período e o diagnóstico da semana;
 * 5. Ao lado: a meta do período (editável), a sequência de dias e o ritmo (páginas por hora das sessões).
 */

const PERIODS = {
  week: { label: "Semana", phrase: "nesta semana", previous: "semana anterior", books: "Livros da semana", per: "por dia", goal: "Meta da semana" },
  month: { label: "Mês", phrase: "neste mês", previous: "mês anterior", books: "Livros do mês", per: "por dia", goal: "Meta do mês" },
  year: { label: "Ano", phrase: "neste ano", previous: "ano anterior", books: "Livros do ano", per: "por mês", goal: "Desafio do ano" },
};
const WEEKDAYS = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
const DAY = 86400000;

const parseDate = (text) => {
  const [year, month, day] = String(text).split("-").map(Number);
  return new Date(year, month - 1, day);
};
const startOfToday = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};
const shortMonth = (date) => date.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");

/** "21 – 27 dez", "29 dez – 4 jan", "Dezembro de 2026", "2026". */
function periodTitle(data) {
  const start = parseDate(data.start);
  const end = parseDate(data.end);
  if (data.period === "week") {
    return start.getMonth() === end.getMonth()
      ? `${start.getDate()} – ${end.getDate()} ${shortMonth(end)}`
      : `${start.getDate()} ${shortMonth(start)} – ${end.getDate()} ${shortMonth(end)}`;
  }
  if (data.period === "month") {
    const text = start.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  return String(start.getFullYear());
}

/** Quantos itens do período atual já começaram (dias da semana ou do mês, meses do ano). */
function elapsedItems(data) {
  if (!data.is_current) return data.buckets.length;
  if (data.period === "year") return new Date().getMonth() + 1;
  return Math.max(1, Math.round((startOfToday() - parseDate(data.start)) / DAY) + 1);
}

/** Totais de um trecho (os primeiros `count` itens), para comparar períodos do mesmo tamanho. */
function slice(data, count) {
  const items = data.buckets.slice(0, count);
  return {
    active: items.filter(hasReading).length,
    minutes: items.reduce((sum, item) => sum + item.minutes, 0),
    pages: items.reduce((sum, item) => sum + item.pages, 0),
    books: items.reduce((sum, item) => sum + item.books, 0),
  };
}

function yearProgress() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 1);
  const next = new Date(now.getFullYear() + 1, 0, 1);
  return (startOfToday() - start + DAY) / (next - start);
}

const ICONS = {
  days: <path d="M5 6.5h14v13H5zM5 10.5h14M9 4v4M15 4v4" />,
  time: <><circle cx="12" cy="12.5" r="7.5" /><path d="M12 8.5v4.2l2.8 1.8M10 3.5h4" /></>,
  pages: <><path d="M4.5 5.5c2.6-.8 5-.3 7.5 1.2v12c-2.5-1.5-4.9-2-7.5-1.2zM19.5 5.5c-2.6-.8-5-.3-7.5 1.2v12c2.5-1.5 4.9-2 7.5-1.2z" /><path d="M12 6.7v12" /></>,
  notes: <><path d="M6 3.5h9l3 3v14H6z" /><path d="M9 10h6M9 13.5h6M9 17h3.5" /></>,
  books: <><path d="M5 4.5h4v15H5zM10 4.5h4v15h-4zM15.2 5.2l3.7-1 3.1 14.5-3.7 1z" /></>,
};

function Kpi({ icon, label, value, detail, delta }) {
  return (
    <div className="rep-kpi">
      <span className="rep-kpi__icon" aria-hidden="true"><svg viewBox="0 0 24 24">{ICONS[icon]}</svg></span>
      <span className="rep-kpi__label">{label}</span>
      <strong className="rep-kpi__value">{value}</strong>
      {detail && <span className="rep-kpi__detail">{detail}</span>}
      {delta && <span className={`rep-kpi__delta${delta.up ? " is-up" : delta.down ? " is-down" : ""}`}>{delta.text}</span>}
    </div>
  );
}

/** "+25% vs. semana anterior", "sem mudança vs. semana anterior", "novo nesta semana". */
function compare(now, before, previous, phrase) {
  if (!before && !now) return null;
  if (!before) return { text: `novo ${phrase}`, up: true };
  const change = Math.round(((now - before) / before) * 100);
  if (change === 0) return { text: `sem mudança vs. ${previous}` };
  return { text: `${change > 0 ? "+" : ""}${change}% vs. ${previous}`, up: change > 0, down: change < 0 };
}

export default function ProgressPage() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState("week");
  const [offset, setOffset] = useState(0);
  const [metric, setMetric] = useState("minutes");
  const [data, setData] = useState(null);
  const [before, setBefore] = useState(null);
  const [calendar, setCalendar] = useState(null);
  const [readings, setReadings] = useState({ books: [], candidates: [] });
  const [goal, setGoal] = useState(null);
  const [editingGoal, setEditingGoal] = useState(false);
  const [version, setVersion] = useState(0); // muda depois de cada alteração para recarregar os números
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState(false);
  const { notify } = useToast();
  const { syncEntry, addEntry } = useLibrary(); // a estante também recebe os livros e páginas novos
  const config = PERIODS[period];

  useEffect(() => {
    apiRequest("/reading-goal/").then(setGoal).catch(() => setGoal(null));
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const query = `period=${period}&offset=${offset}`;
    Promise.all([
      apiRequest(`/reading-stats/?${query}`),
      apiRequest(`/reading-stats/?period=${period}&offset=${offset - 1}`).catch(() => null),
      apiRequest(`/reading-progress/?${query}`),
    ])
      .then(([current, previous, tracked]) => {
        if (!active) return;
        setData(current);
        setBefore(previous);
        setReadings(tracked || { books: [], candidates: [] });
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [period, offset, version]);

  // Calendário: o próprio mês no período "mês"; na semana, o mês em que ela começa.
  useEffect(() => {
    if (!data || data.period === "year") return undefined;
    if (data.period === "month") {
      setCalendar(data);
      return undefined;
    }
    let active = true;
    const start = parseDate(data.start);
    const now = new Date();
    const monthOffset = start.getFullYear() * 12 + start.getMonth() - (now.getFullYear() * 12 + now.getMonth());
    apiRequest(`/reading-stats/?period=month&offset=${monthOffset}`)
      .then((result) => { if (active) setCalendar(result); })
      .catch(() => { if (active) setCalendar(null); });
    return () => { active = false; };
  }, [data]);

  const refresh = useCallback(() => setVersion((value) => value + 1), []);

  function choosePeriod(next) {
    setPeriod(next);
    setOffset(0);
    setCalendar(null);
  }

  async function saveGoal(payload) {
    setGoal(await apiRequest("/reading-goal/", { method: "PATCH", body: JSON.stringify(payload) }));
    setEditingGoal(false);
  }

  async function addReading(item) {
    await apiRequest("/reading-progress/", { method: "POST", body: JSON.stringify({ entry: item.entry }) });
    refresh();
  }

  /** Obra nova do catálogo: entra na biblioteca como "Lendo" e já passa a ser acompanhada aqui. */
  async function addFromCatalog(book) {
    const entry = await addBookToLibrary(book, "READING");
    addEntry(entry);
    await apiRequest("/reading-progress/", { method: "POST", body: JSON.stringify({ entry: entry.id }) });
    refresh();
    return { entry: entry.id, book: entry.book, pages_read: entry.pages_read || 0, status: entry.status, isNew: true };
  }

  /** Cartão da semana: números, dias lidos, o livro que mais avançou e uma anotação favorita (se houver). */
  async function shareWeek() {
    setSharing(true);
    try {
      const start = parseDate(data.start);
      const end = parseDate(data.end);
      const format = (day) => day.toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(".", "");
      const top = [...readings.books].sort((a, b) => b.period.pages - a.period.pages)[0];
      const favorites = await apiRequest("/reading-notes/?favorite=1&page=1").catch(() => null);
      const note = (favorites?.results || [])[0];
      const blob = await drawWeekCard({
        range: `${format(start)} a ${format(end)}`,
        pages: data.totals.pages || 0,
        minutes: data.totals.minutes || 0,
        days: data.buckets.map((item) => item.pages > 0 || item.minutes > 0),
        book: top && top.period.pages > 0 ? { ...top.book, pages: top.period.pages } : undefined,
        note: note ? { text: note.text, book_title: note.book_title, page: note.page } : undefined,
      });
      const result = await shareOrDownload(blob, `semana-shelf-${data.start}.png`);
      if (result === "downloaded") notify({ title: "Cartão da semana baixado", description: "A imagem está na pasta de downloads." });
    } catch (shareError) {
      notify({ title: "Não deu para gerar o cartão", description: shareError.message });
    } finally {
      setSharing(false);
    }
  }

  async function removeReading(item) {
    await apiRequest(`/reading-progress/${item.entry}/`, { method: "DELETE" });
    refresh();
  }

  async function savePage(item, page, details) {
    const total = item.book.total_pages;
    if (item.isNew) {
      // Página em que a pessoa já estava ao começar a acompanhar: marca o ponto de partida, não conta como leitura.
      syncEntry(await apiRequest(`/library/${item.entry}/`, { method: "PATCH", body: JSON.stringify({ pages_read: page, baseline: true }) }));
      refresh();
      notify({ title: `${item.book.title} entrou nas suas leituras`, description: `Começando da pág. ${page}${total ? ` de ${total}` : ""}. O que você ler daqui em diante conta no relatório.` });
      return;
    }
    // Chegou à última página: o livro passa a "lido" (o backend registra o livro concluído).
    const body = { ...(total && page === total ? { pages_read: page, status: "READ" } : { pages_read: page }), ...detailsBody(details) };
    syncEntry(await apiRequest(`/library/${item.entry}/`, { method: "PATCH", body: JSON.stringify(body) }));
    refresh();
    const delta = page - item.pages_read;
    const periodPages = readings.books.reduce((sum, book) => sum + book.period.pages, 0) + delta;
    const phrase = data?.is_current ? config.phrase : "neste período";
    if (body.status === "READ") {
      announceFinished(item.entry);
      notify({ tone: "celebrate", title: `Você terminou ${item.book.title}!`, description: `${amount(Math.max(0, periodPages), "página", "páginas")} ${phrase}.` });
    } else if (delta > 0) {
      notify({
        title: `+${amount(delta, "página", "páginas")} em ${item.book.title}`,
        description: `Agora na pág. ${page}${total ? ` de ${total} (${Math.round((page / total) * 100)}%)` : ""} · ${amount(periodPages, "página", "páginas")} ${phrase}.`,
      });
    } else {
      notify({ title: "Página corrigida", description: `${item.book.title} voltou para a pág. ${page}; o relatório já desconta a diferença.` });
    }
  }

  const daily = dailyGoal(goal);
  const goalKey = daily?.unit === "PAGES" ? "pages" : "minutes";
  const showGoal = (value) => (goalKey === "pages" ? amount(value, "página", "páginas") : durationText(value));
  const ready = data && data.period === period;
  const elapsed = ready ? elapsedItems(data) : 0;
  const now = ready ? slice(data, data.buckets.length) : null;
  // Comparação justa: com o período em andamento, só o mesmo trecho do anterior (os mesmos dias ou meses).
  const then = before && ready ? slice(before, data.is_current ? Math.min(elapsed, before.buckets.length) : before.buckets.length) : null;
  const previousNotes = before?.totals?.notes ?? null;

  // Rótulos do gráfico.
  const start = ready ? parseDate(data.start) : null;
  const labels = ready ? data.buckets.map((item) => item.label) : [];
  const titles = ready
    ? data.buckets.map((item, index) => {
        if (period === "week") {
          const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
          return `${WEEKDAYS[index]}, ${day.toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(".", "")}`;
        }
        if (period === "month") return `Dia ${index + 1}`;
        return new Date(start.getFullYear(), index, 1).toLocaleDateString("pt-BR", { month: "long" });
      })
    : [];
  const futureFrom = ready && data.is_current ? elapsed : null;
  const goalLine = period !== "year" && daily?.daily && metric === goalKey ? daily.daily : null;
  const chartEmpty = ready && !data.buckets.some((item) => item[metric] > 0);

  // Calendário: em que dias do mês a semana escolhida cai.
  const calendarMonth = calendar ? parseDate(calendar.start) : null;
  let weekRange = null;
  if (ready && period === "week" && calendarMonth) {
    const end = parseDate(data.end);
    const first = start.getMonth() === calendarMonth.getMonth() ? start.getDate() : 1;
    const last = end.getMonth() === calendarMonth.getMonth() ? end.getDate() : calendar.buckets.length;
    weekRange = [first, last];
  }
  const calendarMet = calendar && daily ? calendar.buckets.filter((day) => metGoal(day, daily)).length : 0;

  // Meta do período: a diária vezes os dias do período; no ano, o desafio de livros.
  const periodTarget = daily?.daily && period !== "year" ? daily.daily * data?.buckets.length : 0;
  const periodDone = ready ? data.totals[goalKey] || 0 : 0;
  const expectedNow = daily?.daily && ready ? daily.daily * elapsed : 0;
  const yearBooks = ready ? (data.is_current ? data.year_books : data.totals.books) : 0;
  const yearTarget = goal?.target_books_year || 0;
  const expectedBooks = yearTarget * (ready && data.is_current ? yearProgress() : 1);

  const bestIndex = ready ? data.buckets.reduce((best, item, index, list) => (item.minutes + item.pages > list[best].minutes + list[best].pages ? index : best), 0) : 0;
  const bestItem = ready ? data.buckets[bestIndex] : null;
  const activeCount = ready ? data.buckets.filter(hasReading).length : 0;

  return (
    <section id="library-content" className="prog rep" aria-labelledby="reading-progress-title" aria-busy={loading}>
      <header className="prog-header rep-header">
        <div>
          <p className="prog-eyebrow">Relatório</p>
          <h1 id="reading-progress-title">Seu progresso</h1>
        </div>
        {ready && period === "week" && (data.totals.pages > 0 || data.totals.minutes > 0) && (
          <button type="button" className="prog-ghost" onClick={shareWeek} disabled={sharing}>
            {sharing ? "Gerando…" : "Compartilhar a semana"}
          </button>
        )}
      </header>

      <div className="rep-toolbar">
        <div className="prog-tabs" role="group" aria-label="Período do relatório">
          {Object.entries(PERIODS).map(([id, item]) => (
            <button type="button" key={id} className={period === id ? "is-active" : ""} aria-pressed={period === id} onClick={() => choosePeriod(id)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="prog-period rep-nav">
          <button type="button" className="prog-step" aria-label={`Ver ${config.previous}`} disabled={offset <= -600 || loading} onClick={() => setOffset((value) => value - 1)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6" /></svg>
          </button>
          <h2 aria-live="polite">{ready ? periodTitle(data) : "…"}</h2>
          <button type="button" className="prog-step" aria-label="Ver o período seguinte" disabled={offset >= 0 || loading} onClick={() => setOffset((value) => value + 1)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6" /></svg>
          </button>
          {offset < 0 && <button type="button" className="prog-today" onClick={() => setOffset(0)}>Hoje</button>}
        </div>
      </div>

      {error && <p className="prog-error" role="alert">{error}</p>}

      {ready ? (
        <div className={`rep-body${loading ? " is-loading" : ""}`}>
          <div className="rep-kpis">
            {period === "year" ? (
              <Kpi icon="books" label="Livros concluídos" value={number(now.books)} delta={then && compare(now.books, then.books, config.previous, config.phrase)} />
            ) : (
              <Kpi
                icon="days"
                label="Dias ativos"
                value={number(now.active)}
                detail={`de ${elapsed} ${elapsed === 1 ? "dia" : "dias"}`}
                delta={then && compare(now.active, then.active, config.previous, config.phrase)}
              />
            )}
            <Kpi icon="time" label="Tempo de leitura" value={durationText(now.minutes)} delta={then && compare(now.minutes, then.minutes, config.previous, config.phrase)} />
            <Kpi icon="pages" label="Páginas lidas" value={number(now.pages)} delta={then && compare(now.pages, then.pages, config.previous, config.phrase)} />
            <Kpi
              icon="notes"
              label="Anotações"
              value={number(data.totals.notes || 0)}
              delta={previousNotes !== null && !data.is_current ? compare(data.totals.notes || 0, previousNotes, config.previous, config.phrase) : null}
              detail={data.totals.sessions ? amount(data.totals.sessions, "sessão", "sessões") : null}
            />
          </div>

          <div className="rep-grid">
            <div className="rep-main">
              <section className="prog-panel rep-chart" aria-labelledby="rep-chart-title">
                <div className="prog-panel__head">
                  <h2 id="rep-chart-title" className="prog-section-title">{metric === "minutes" ? "Tempo" : "Páginas"} {config.per}</h2>
                  <div className="prog-view" role="group" aria-label="O que mostrar">
                    {[["minutes", "Tempo"], ["pages", "Páginas"]].map(([id, label]) => (
                      <button type="button" key={id} className={metric === id ? "is-active" : ""} aria-pressed={metric === id} onClick={() => setMetric(id)}>{label}</button>
                    ))}
                  </div>
                </div>
                <div className="prog-chart-wrap">
                  {chartEmpty ? (
                    <div className="prog-chart-empty">
                      <strong>Nada {metric === "minutes" ? "cronometrado" : "registrado"} {data.is_current ? config.phrase : "neste período"}</strong>
                      <span>Suas sessões e páginas viram barras aqui. Comece uma leitura na estante.</span>
                      <button type="button" className="prog-solid" onClick={() => navigate("/biblioteca")}>Ir para a estante</button>
                    </div>
                  ) : (
                    <PeriodBars
                      key={`${period}-${offset}-${metric}`}
                      buckets={data.buckets}
                      metric={metric}
                      labels={labels}
                      titles={titles}
                      futureFrom={futureFrom}
                      goalLine={goalLine}
                    />
                  )}
                </div>
              </section>

              {period !== "year" && (
                <section className="prog-panel rep-calendar" aria-labelledby="rep-calendar-title">
                  <div className="prog-panel__head">
                    <h2 id="rep-calendar-title" className="prog-section-title">
                      {calendarMonth ? calendarMonth.toLocaleDateString("pt-BR", { month: "long", year: "numeric" }) : "Calendário"}
                      {calendar && daily ? <span className="rep-muted-inline"> · {amount(calendarMet, "meta batida", "metas batidas")}</span> : null}
                    </h2>
                  </div>
                  <div className="rep-calendar__body">
                    {calendar ? (
                      <MonthCalendar year={calendarMonth.getFullYear()} month={calendarMonth.getMonth()} days={calendar.buckets} goal={daily} highlight={weekRange} />
                    ) : (
                      <p className="prog-muted" role="status">Montando o calendário…</p>
                    )}
                  </div>
                </section>
              )}

              <TrackedBooks
                books={readings.books}
                candidates={readings.candidates}
                periodNoun={data.is_current ? config.phrase.charAt(0).toUpperCase() + config.phrase.slice(1) : "No período"}
                onAdd={addReading}
                onAddFromCatalog={addFromCatalog}
                onRemove={removeReading}
                onSavePage={savePage}
                onExplore={() => navigate("/catalogo")}
              />

            </div>

            <aside className="rep-side" aria-label="Metas e ritmo">
              <section className="rep-card">
                <div className="rep-card__head">
                  <h2 className="prog-section-title">{config.goal}</h2>
                  {goal && !editingGoal && <button type="button" className="prog-link" onClick={() => setEditingGoal(true)}>Editar</button>}
                </div>
                {editingGoal && goal ? (
                  <GoalForm goal={goal} onSave={saveGoal} onCancel={() => setEditingGoal(false)} />
                ) : period === "year" ? (
                  <GoalProgress
                    value={yearBooks}
                    target={yearTarget}
                    show={(value) => amount(value, "livro", "livros")}
                    note={
                      !yearTarget ? "Defina quantos livros quer ler no ano."
                        : yearBooks >= yearTarget ? "Desafio cumprido."
                        : data.is_current
                          ? yearBooks === 0 ? "Conclua o primeiro livro para medir o ritmo."
                            : Math.abs(yearBooks - expectedBooks) < 0.5 ? "No ritmo do desafio."
                            : `${amount(Math.round(Math.abs(yearBooks - expectedBooks)), "livro", "livros")} ${yearBooks > expectedBooks ? "à frente" : "atrás"} do ritmo.`
                          : `Ficou a ${amount(yearTarget - yearBooks, "livro", "livros")} do desafio.`
                    }
                    marker={data.is_current ? Math.min(1, yearProgress()) : null}
                  />
                ) : periodTarget ? (
                  <GoalProgress
                    value={periodDone}
                    target={periodTarget}
                    show={showGoal}
                    note={
                      periodDone >= periodTarget ? "Meta batida. Tudo o que vier agora é bônus."
                        : data.is_current
                          ? `Faltam ${showGoal(periodTarget - periodDone)} para bater a meta${periodDone >= expectedNow ? " — você está no ritmo." : `; até hoje o esperado era ${showGoal(expectedNow)}.`}`
                          : `Ficou a ${showGoal(periodTarget - periodDone)} da meta.`
                    }
                    marker={data.is_current ? elapsed / data.buckets.length : null}
                  />
                ) : (
                  <p className="prog-muted">Defina uma meta diária para acompanhar o período.</p>
                )}
                {daily?.daily && period !== "year" && !editingGoal && (
                  <p className="rep-card__foot">{showGoal(daily.daily)} por dia × {data.buckets.length} dias</p>
                )}
              </section>

              <section className="rep-card rep-streak">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21c-3.9 0-6.5-2.6-6.5-6.1 0-3.2 2.3-5 3.6-7.4.4 1.6 1.3 2.6 2.4 3.1C11.3 7.4 12.6 4.6 15.4 3c-.5 3 1.4 4.6 2.6 6.6.8 1.3 1.5 2.9 1.5 4.9 0 3.9-3 6.5-7.5 6.5Z" /></svg>
                <div>
                  <strong>{amount(data.streak.current, "dia seguido", "dias seguidos")}</strong>
                  {(data.streak.best > data.streak.current || (data.streak.current > 0 && !data.streak.read_today)) && (
                    <span>
                      {[
                        data.streak.current > 0 && !data.streak.read_today ? "Leia hoje para manter" : "",
                        data.streak.best > data.streak.current ? `recorde de ${amount(data.streak.best, "dia", "dias")}` : "",
                      ].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </div>
              </section>

              <section className="rep-card">
                <h2 className="prog-section-title">Ritmo {data.is_current ? config.phrase : "no período"}</h2>
                <dl className="rep-facts">
                  <div>
                    <dt>Páginas por hora</dt>
                    <dd>{data.totals.pages_per_hour ? number(data.totals.pages_per_hour) : "—"}</dd>
                  </div>
                  <div>
                    <dt>Sessões cronometradas</dt>
                    <dd>{number(data.totals.sessions || 0)}</dd>
                  </div>
                  <div>
                    <dt>Média por {period === "year" ? "mês ativo" : "dia ativo"}</dt>
                    <dd>{activeCount ? durationText(Math.round(now.minutes / activeCount)) : "—"}</dd>
                  </div>
                  <div>
                    <dt>Melhor {period === "year" ? "mês" : "dia"}</dt>
                    <dd>{bestItem && hasReading(bestItem) ? titles[bestIndex] : "—"}</dd>
                  </div>
                </dl>
                {!data.totals.pages_per_hour && (
                  <p className="rep-card__foot">O ritmo aparece quando você informa a página em que parou ao encerrar uma sessão.</p>
                )}
              </section>
            </aside>
          </div>
        </div>
      ) : (
        !loading && !error && <p className="prog-muted">Não foi possível carregar seu progresso.</p>
      )}
      {loading && !ready && <p className="prog-muted" role="status">Reunindo suas leituras…</p>}
    </section>
  );
}

function GoalProgress({ value, target, show, note, marker }) {
  const percent = target ? Math.min(100, Math.round((value / target) * 100)) : 0;
  return (
    <div className={`rep-goal${percent >= 100 ? " is-met" : ""}`}>
      <p className="rep-goal__numbers"><strong>{show(value)}</strong> <span>de {show(target)}</span></p>
      <div className="rep-goal__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Progresso da meta">
        <i style={{ width: `${percent}%` }} />
        {marker !== null && marker < 1 && <b style={{ left: `${marker * 100}%` }} title="Onde você deveria estar hoje" />}
      </div>
      <p className="rep-goal__note">{note}</p>
    </div>
  );
}
