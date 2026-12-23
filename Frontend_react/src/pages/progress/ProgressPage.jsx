import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import ProgressGoals from "@/features/progress/ProgressGoals";
import ReadingDiagnosis from "@/features/progress/ReadingDiagnosis";
import TrackedBooks from "@/features/progress/TrackedBooks";
import TrendLineChart from "@/features/progress/TrendLineChart";
import { diagnose } from "@/features/progress/diagnose";
import { useLibrary } from "@/app/LibraryContext";
import { useToast } from "@/app/ToastContext";
import { drawWeekCard, shareOrDownload } from "@/features/progress/weekCard";
import { addBookToLibrary } from "@/lib/addBook";
import { apiRequest } from "@/lib/api";
import "./progress.css";

const amount = (value, one, many) => `${Number(value).toLocaleString("pt-BR")} ${value === 1 ? one : many}`;

/*
 * Progresso, sem seletor de período: a página fala sempre do agora.
 * 1. Suas leituras: cada livro acompanhado em 3D, com o próprio progresso, ritmo e previsão;
 * 2. Diagnóstico da semana, calculado sobre a soma dessas leituras;
 * 3. Metas (sequência de dias, tempo da semana e desafio do ano), discretas;
 * 4. Evolução: uma linha por semana, mês ou ano (escolha do usuário), com o valor escrito sobre cada ponto.
 */

const WEEK = { noun: "da semana", phrase: "nesta semana", units: ["dia", "dias"], previous: "vs. semana anterior" };

// Escala da evolução: cada ponto do gráfico é uma semana, um mês ou um ano.
const SCALES = [
  { id: "week", label: "Semana", title: "Evolução nesta semana", emptyNoun: "nesta semana", unitNoun: "dia" },
  { id: "month", label: "Mês", count: 12, title: "Evolução nos últimos 12 meses", emptyNoun: "nos últimos 12 meses", unitNoun: "mês" },
  { id: "year", label: "Ano", count: 5, title: "Evolução nos últimos 5 anos", emptyNoun: "nos últimos 5 anos", unitNoun: "ano" },
];

const METRIC_EMPTY = { pages: "de páginas", minutes: "de tempo registrado", books: "de livros concluídos" };

const METRICS = [
  { id: "pages", label: "Páginas" },
  { id: "minutes", label: "Tempo" },
  { id: "books", label: "Livros" },
];


const DAY = 86400000;
const parseDate = (text) => {
  const [year, month, day] = String(text).split("-").map(Number);
  return new Date(year, month - 1, day);
};
const startOfToday = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

/** Dias da semana atual que já começaram (segunda = 1). */
const elapsedDays = (data) => Math.max(1, Math.round((startOfToday() - parseDate(data.start)) / DAY) + 1);

const WEEKDAYS = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];

/**
 * Os 7 dias da semana atual no formato do gráfico: rótulo por extenso ("segunda"), abreviado no celular
 * ("seg") e, no balão, o dia com a data. Os dias que ainda não chegaram ficam sem ponto.
 */
function weekTrend(data, elapsed) {
  const start = parseDate(data.start);
  const periods = data.buckets.map((item, i) => {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const date = day.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    return { offset: i, label: WEEKDAYS[i], short: item.label, title: `${WEEKDAYS[i][0].toUpperCase()}${WEEKDAYS[i].slice(1)}, ${date}`, pages: item.pages, minutes: item.minutes, books: item.books };
  });
  const currentIndex = Math.min(periods.length, elapsed) - 1;
  const best = {};
  for (const key of ["pages", "minutes", "books"]) {
    const past = periods.slice(0, currentIndex + 1);
    const top = Math.max(...past.map((item) => item[key]));
    best[key] = top > 0 ? past.findLastIndex((item) => item[key] === top) : null;
  }
  return { period: "week", periods, best, currentIndex };
}

function yearProgress() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 1);
  const next = new Date(now.getFullYear() + 1, 0, 1);
  return (startOfToday() - start + DAY) / (next - start);
}

export default function ProgressPage() {
  const navigate = useNavigate();
  const [metric, setMetric] = useState("pages");
  const [scale, setScale] = useState("month");
  const [data, setData] = useState(null);
  const [trend, setTrend] = useState(null);
  const [readings, setReadings] = useState({ books: [], candidates: [] });
  const [goal, setGoal] = useState(null);
  const [version, setVersion] = useState(0); // muda depois de cada alteração para recarregar os números
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState(false);
  const [addSignal, setAddSignal] = useState(0); // pedido vindo do diagnóstico para abrir "Adicionar leitura"
  const { notify } = useToast();
  const { syncEntry, addEntry } = useLibrary(); // a estante também recebe os livros e páginas novos

  useEffect(() => {
    apiRequest("/reading-goal/").then(setGoal).catch(() => setGoal(null));
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    Promise.all([apiRequest("/reading-stats/?period=week"), apiRequest("/reading-progress/?period=week")])
      .then(([week, tracked]) => {
        if (!active) return;
        setData(week);
        setReadings(tracked || { books: [], candidates: [] });
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [version]);

  // A evolução tem a própria escala (meses ou anos); se falhar, o resto da página segue.
  // A semana usa os dias que a página já carregou, então não busca nada.
  useEffect(() => {
    if (scale === "week") return undefined;
    let active = true;
    const { count } = SCALES.find((item) => item.id === scale);
    apiRequest(`/reading-stats/?trend=${scale}&count=${count}`)
      .then((result) => { if (active) setTrend(result); })
      .catch(() => { if (active) setTrend(null); });
    return () => { active = false; };
  }, [scale, version]);

  const refresh = useCallback(() => setVersion((value) => value + 1), []);

  async function saveGoal(payload) {
    setGoal(await apiRequest("/reading-goal/", { method: "PATCH", body: JSON.stringify(payload) }));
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
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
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

  async function savePage(item, page) {
    const total = item.book.total_pages;
    if (item.isNew) {
      // Página em que a pessoa já estava ao começar a acompanhar: marca o ponto de partida, não conta como leitura.
      syncEntry(await apiRequest(`/library/${item.entry}/`, { method: "PATCH", body: JSON.stringify({ pages_read: page, baseline: true }) }));
      refresh();
      notify({ title: `${item.book.title} entrou nas suas leituras`, description: `Começando da pág. ${page}${total ? ` de ${total}` : ""}. O que você ler daqui em diante conta na semana.` });
      return;
    }
    // Chegou à última página: o livro passa a "lido" (o backend registra o livro concluído).
    const body = total && page === total ? { pages_read: page, status: "READ" } : { pages_read: page };
    syncEntry(await apiRequest(`/library/${item.entry}/`, { method: "PATCH", body: JSON.stringify(body) }));
    refresh();
    // Retorno imediato do que entrou: quanto avançou e como fica a semana (as leituras acompanhadas somadas).
    const delta = page - item.pages_read;
    const weekPages = readings.books.reduce((sum, book) => sum + book.period.pages, 0) + delta;
    if (body.status === "READ") {
      notify({ tone: "celebrate", title: `Você terminou ${item.book.title}!`, description: `${amount(Math.max(0, weekPages), "página", "páginas")} nesta semana.` });
    } else if (delta > 0) {
      notify({
        title: `+${amount(delta, "página", "páginas")} em ${item.book.title}`,
        description: `Agora na pág. ${page}${total ? ` de ${total} (${Math.round((page / total) * 100)}%)` : ""} · ${amount(weekPages, "página", "páginas")} nesta semana.`,
      });
    } else {
      notify({ title: "Página corrigida", description: `${item.book.title} voltou para a pág. ${page}; a semana já desconta a diferença.` });
    }
  }

  const elapsed = data ? Math.min(7, elapsedDays(data)) : 1;
  const report = data
    ? diagnose({
        books: readings.books,
        data,
        period: "week",
        noun: WEEK.phrase,
        previousNoun: WEEK.previous,
        units: WEEK.units,
        elapsed,
        goal: goal && { unit: goal.goal_unit, daily: goal.goal_unit === "PAGES" ? goal.target_pages : goal.target_minutes },
      })
    : null;
  const config = SCALES.find((item) => item.id === scale);
  const week = data ? weekTrend(data, elapsed) : null;
  const chart = scale === "week" ? week : trend?.period === scale ? trend : null;
  const trendReady = Boolean(chart);
  // Quantos períodos (até o atual) tiveram leitura na métrica escolhida: com 0 ou 1 a curva não diz nada.
  const activePeriods = chart
    ? chart.periods.slice(0, (chart.currentIndex ?? chart.periods.length - 1) + 1).filter((item) => item[metric] > 0).length
    : 0;

  return (
    <section id="library-content" className="prog" aria-labelledby="reading-progress-title" aria-busy={loading}>
      <header className="prog-header">
        <div>
          <p className="prog-eyebrow">Evolução</p>
          <h1 id="reading-progress-title">Seu progresso</h1>
        </div>
        {data && (data.totals.pages > 0 || data.totals.minutes > 0) && (
          <button type="button" className="prog-ghost" onClick={shareWeek} disabled={sharing}>
            {sharing ? "Gerando…" : "Compartilhar a semana"}
          </button>
        )}
      </header>

      {error && <p className="prog-error" role="alert">{error}</p>}

      {data ? (
        <div className={`prog-body${loading ? " is-loading" : ""}`}>
          <ProgressGoals
            goal={goal}
            minutes={data.totals.minutes}
            pages={data.totals.pages || 0}
            days={data.buckets}
            elapsedDays={elapsed}
            streak={data.streak || { current: 0, best: 0, read_today: false }}
            yearBooks={data.year_books || 0}
            yearProgress={yearProgress()}
            onSaveGoal={saveGoal}
          />

          <TrackedBooks
            books={readings.books}
            candidates={readings.candidates}
            periodNoun="Nesta semana"
            onAdd={addReading}
            onAddFromCatalog={addFromCatalog}
            onRemove={removeReading}
            onSavePage={savePage}
            onExplore={() => navigate("/catalogo")}
            openSignal={addSignal}
          />

          <ReadingDiagnosis report={report} title={WEEK.noun} onAddReading={() => setAddSignal((value) => value + 1)} />

          <section className="prog-panel prog-panel--trend" aria-labelledby="progress-evolution-title">
            <div className="prog-panel__head">
              <h2 id="progress-evolution-title" className="prog-section-title">{config.title}</h2>
              <div className="prog-trend-controls">
                <div className="prog-tabs" role="group" aria-label="Evolução por">
                  {SCALES.map((item) => (
                    <button type="button" key={item.id} className={scale === item.id ? "is-active" : ""} aria-pressed={scale === item.id} onClick={() => setScale(item.id)}>
                      {item.label}
                    </button>
                  ))}
                </div>
                <div className="prog-view" role="group" aria-label="O que mostrar">
                  {METRICS.map((item) => (
                    <button type="button" key={item.id} className={metric === item.id ? "is-active" : ""} aria-pressed={metric === item.id} onClick={() => setMetric(item.id)}>
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="prog-chart-wrap" aria-busy={!trendReady}>
              {trendReady && activePeriods === 0 ? (
                <div className="prog-chart-empty">
                  <strong>Ainda nada {METRIC_EMPTY[metric]} {config.emptyNoun}</strong>
                  <span>Registre páginas ou use o cronômetro e a curva começa a aparecer aqui.</span>
                </div>
              ) : trendReady ? (
                <TrendLineChart
                  key={`${scale}-${metric}`}
                  periods={chart.periods}
                  metric={metric}
                  best={chart.best[metric]}
                  currentIndex={chart.currentIndex ?? null}
                />
              ) : (
                <p className="prog-muted" role="status">Calculando a evolução…</p>
              )}
            </div>
            {trendReady && activePeriods === 1 && (
              <p className="prog-chart-hint">A curva ganha forma a partir do segundo {config.unitNoun} com leitura. Até lá, compare na escala Semana.</p>
            )}
          </section>
        </div>
      ) : (
        !loading && !error && <p className="prog-muted">Não foi possível carregar seu progresso.</p>
      )}
      {loading && !data && <p className="prog-muted" role="status">Reunindo suas leituras…</p>}
    </section>
  );
}
