import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import CountUp from "@/components/CountUp";
import ProgressGoals from "@/features/progress/ProgressGoals";
import ReadingChart, { formatMetric } from "@/features/progress/ReadingChart";
import ReadingDiagnosis from "@/features/progress/ReadingDiagnosis";
import TrackedBooks from "@/features/progress/TrackedBooks";
import { diagnose } from "@/features/progress/diagnose";
import { apiRequest } from "@/lib/api";
import "./progress.css";

/*
 * Progresso, das leituras ao detalhe:
 * 1. Suas leituras: cada livro acompanhado em 3D, com o próprio progresso, ritmo e previsão;
 * 2. Diagnóstico do período, calculado sobre a soma dessas leituras;
 * 3. Metas (sequência de dias, tempo do período e desafio do ano), discretas;
 * 4. Evolução: números que são abas do gráfico, com o período anterior como referência.
 * O período (semana, mês, ano e a navegação) vale para a página inteira.
 */

const PERIODS = [
  { id: "week", label: "Semana", noun: "da semana", phrase: "nesta semana", units: ["dia", "dias"], previous: "à semana anterior" },
  { id: "month", label: "Mês", noun: "do mês", phrase: "neste mês", units: ["dia", "dias"], previous: "ao mês anterior" },
  { id: "year", label: "Ano", noun: "do ano", phrase: "neste ano", units: ["mês", "meses"], previous: "ao ano anterior" },
];

const METRICS = [
  { id: "pages", label: "Páginas" },
  { id: "minutes", label: "Tempo" },
  { id: "books", label: "Livros concluídos" },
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

/** Índice do primeiro dia (ou mês) que ainda não chegou no período atual; null se o período já acabou. */
function futureIndex(data) {
  if (!data?.is_current) return null;
  if (data.period === "year") return new Date().getMonth() + 1 < 12 ? new Date().getMonth() + 1 : null;
  const days = Math.round((startOfToday() - parseDate(data.start)) / DAY);
  return days + 1 < data.buckets.length ? days + 1 : null;
}

/** Dias corridos do período até hoje (o ano conta em dias, não em meses, para a meta diária). */
function elapsedDays(data) {
  const start = parseDate(data.start);
  const end = data.is_current ? startOfToday() : parseDate(data.end);
  return Math.max(1, Math.round((end - start) / DAY) + 1);
}

function change(current, previous) {
  if (!previous) return null;
  const percent = Math.round(((current - previous) / previous) * 100);
  if (percent === 0) return { tone: "flat", text: "igual" };
  return { tone: percent > 0 ? "up" : "down", text: `${percent > 0 ? "+" : "−"}${Math.abs(percent)}%` };
}

function yearProgress() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 1);
  const next = new Date(now.getFullYear() + 1, 0, 1);
  return (startOfToday() - start + DAY) / (next - start);
}

export default function ProgressPage() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState("week");
  const [metric, setMetric] = useState("pages");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState(null);
  const [previous, setPrevious] = useState(null);
  const [readings, setReadings] = useState({ books: [], candidates: [] });
  const [goal, setGoal] = useState(null);
  const [version, setVersion] = useState(0); // muda depois de cada alteração para recarregar os números
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [addSignal, setAddSignal] = useState(0); // pedido vindo do diagnóstico para abrir "Adicionar leitura"

  useEffect(() => {
    apiRequest("/reading-goal/").then(setGoal).catch(() => setGoal(null));
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const query = `period=${period}&offset=${offset}`;
    // O período anterior só alimenta comparações: se falhar, a página segue sem elas.
    const before = offset > -600 ? apiRequest(`/reading-stats/?period=${period}&offset=${offset - 1}`).catch(() => null) : Promise.resolve(null);
    Promise.all([apiRequest(`/reading-stats/?${query}`), before, apiRequest(`/reading-progress/?${query}`)])
      .then(([result, last, tracked]) => {
        if (!active) return;
        setData(result);
        setPrevious(last);
        setReadings(tracked || { books: [], candidates: [] });
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [period, offset, version]);

  const refresh = useCallback(() => setVersion((value) => value + 1), []);

  async function saveGoal(payload) {
    setGoal(await apiRequest("/reading-goal/", { method: "PATCH", body: JSON.stringify(payload) }));
  }

  async function addReading(item) {
    await apiRequest("/reading-progress/", { method: "POST", body: JSON.stringify({ entry: item.entry }) });
    refresh();
  }

  async function removeReading(item) {
    await apiRequest(`/reading-progress/${item.entry}/`, { method: "DELETE" });
    refresh();
  }

  async function savePage(item, page) {
    const total = item.book.total_pages;
    // Chegou à última página: o livro passa a "lido" (o backend registra o livro concluído).
    const body = total && page === total ? { pages_read: page, status: "READ" } : { pages_read: page };
    await apiRequest(`/library/${item.entry}/`, { method: "PATCH", body: JSON.stringify(body) });
    refresh();
  }

  const config = PERIODS.find((item) => item.id === period);
  const buckets = data?.buckets || [];
  const totals = data?.totals || { pages: 0, minutes: 0, books: 0 };
  const future = futureIndex(data);
  const elapsed = future ?? buckets.length;
  const phrase = offset === 0 ? config.phrase : "no período";
  // Período em andamento: compara com os mesmos dias (ou meses) do anterior, não com ele inteiro.
  const beforeTotals = previous
    ? data?.is_current
      ? previous.buckets.slice(0, elapsed).reduce((sum, item) => ({ pages: sum.pages + item.pages, minutes: sum.minutes + item.minutes, books: sum.books + item.books }), { pages: 0, minutes: 0, books: 0 })
      : previous.totals
    : null;
  const report = data
    ? diagnose({
        books: readings.books,
        data,
        period,
        noun: phrase,
        previousNoun: config.previous.replace(/^à /, "vs. ").replace(/^ao /, "vs. "),
        units: config.units,
        elapsed,
        goalMinutes: goal?.target_minutes || 0,
      })
    : null;
  const goalLine = metric === "minutes" && period !== "year" ? goal?.target_minutes || 0 : 0;

  const changePeriod = (next) => {
    setPeriod(next);
    setOffset(0);
  };

  return (
    <section id="library-content" className="prog" aria-labelledby="reading-progress-title" aria-busy={loading}>
      <header className="prog-header">
        <div>
          <p className="prog-eyebrow">Evolução</p>
          <h1 id="reading-progress-title">Seu progresso</h1>
        </div>
        <div className="prog-controls">
          <div className="prog-tabs" role="group" aria-label="Período">
            {PERIODS.map((item) => (
              <button type="button" key={item.id} className={period === item.id ? "is-active" : ""} aria-pressed={period === item.id} onClick={() => changePeriod(item.id)}>
                {item.label}
              </button>
            ))}
          </div>
          {data && (
            <div className="prog-period" role="group" aria-label="Navegar entre períodos">
              <button type="button" className="prog-step" aria-label="Período anterior" disabled={loading || offset <= -600} onClick={() => setOffset((value) => value - 1)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6" /></svg>
              </button>
              <h2 aria-live="polite">{data.title}</h2>
              <button type="button" className="prog-step" aria-label="Próximo período" disabled={loading || offset >= 0} onClick={() => setOffset((value) => value + 1)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6" /></svg>
              </button>
              {offset !== 0 && <button type="button" className="prog-today" onClick={() => setOffset(0)}>Hoje</button>}
            </div>
          )}
        </div>
      </header>

      {error && <p className="prog-error" role="alert">{error}</p>}

      {data ? (
        <div className={`prog-body${loading ? " is-loading" : ""}`}>
          <TrackedBooks
            books={readings.books}
            candidates={readings.candidates}
            periodNoun={phrase[0].toUpperCase() + phrase.slice(1)}
            onAdd={addReading}
            onRemove={removeReading}
            onSavePage={savePage}
            onExplore={() => navigate("/catalogo")}
            openSignal={addSignal}
          />

          <ReadingDiagnosis report={report} title={offset === 0 ? config.noun : "do período"} onAddReading={() => setAddSignal((value) => value + 1)} />

          <ProgressGoals
            goal={goal}
            minutes={totals.minutes}
            elapsedDays={elapsedDays(data)}
            periodNoun={phrase}
            streak={data.streak || { current: 0, best: 0, read_today: false }}
            yearBooks={data.year_books || 0}
            yearProgress={yearProgress()}
            onSaveGoal={saveGoal}
          />

          <section className="prog-panel" aria-labelledby="progress-evolution-title">
            <div className="prog-panel__head">
              <h2 id="progress-evolution-title" className="prog-section-title">Evolução</h2>
              <p className="prog-key" aria-hidden="true">
                <span><i className="is-now" />Este período</span>
                {previous && <span><i className="is-before" />Anterior</span>}
                {goalLine > 0 && <span><i className="is-goal" />Meta</span>}
              </p>
            </div>

            {/* Os números são as abas: escolher um troca o que o gráfico mostra. */}
            <div className="prog-stats" role="tablist" aria-label="O que mostrar no gráfico">
              {METRICS.map((item) => {
                const delta = change(totals[item.id], beforeTotals?.[item.id]);
                const selected = metric === item.id;
                return (
                  <button
                    type="button"
                    role="tab"
                    key={item.id}
                    aria-selected={selected}
                    aria-controls="progress-chart"
                    className={`prog-stat${selected ? " is-active" : ""}`}
                    onClick={() => setMetric(item.id)}
                  >
                    <span className="prog-stat__label">{item.label}</span>
                    <strong><CountUp value={totals[item.id]} format={(value) => formatMetric(item.id, value)} /></strong>
                    <span className={`prog-stat__delta${delta ? ` is-${delta.tone}` : ""}`} title={delta ? `Em relação ${config.previous}${data.is_current ? ", nos mesmos dias" : ""}` : undefined}>
                      {delta ? `${delta.text} vs. anterior` : " "}
                    </span>
                  </button>
                );
              })}
            </div>

            <div id="progress-chart" role="tabpanel" className="prog-chart-wrap">
              <ReadingChart
                key={`${data.title}-${metric}`}
                items={buckets}
                previous={previous?.buckets || []}
                metric={metric}
                unitName={config.units[0]}
                futureFrom={future}
                goalLine={goalLine}
              />
            </div>
          </section>
        </div>
      ) : (
        !loading && !error && <p className="prog-muted">Não foi possível carregar seu progresso.</p>
      )}
      {loading && !data && <p className="prog-muted" role="status">Reunindo suas leituras…</p>}
    </section>
  );
}
