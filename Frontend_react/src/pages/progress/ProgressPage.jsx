import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import CountUp from "@/components/CountUp";
import ReadingChart, { formatMetric } from "@/features/progress/ReadingChart";
import { apiRequest } from "@/lib/api";
import "./progress.css";

/*
 * Progresso, em versão minimalista (padrão de Plausible/Fathom + "data-ink" de Tufte):
 * um único painel em que os números são as próprias abas do gráfico, um gráfico sem enfeites
 * e uma linha de leitura com o que importa (melhor dia e constância). Nada de cartões, legendas ou eixos extras.
 */

const PERIODS = [
  { id: "week", label: "Semana", unit: "dia", units: "dias", previous: "à semana anterior" },
  { id: "month", label: "Mês", unit: "dia", units: "dias", previous: "ao mês anterior" },
  { id: "year", label: "Ano", unit: "mês", units: "meses", previous: "ao ano anterior" },
];

const METRICS = [
  { id: "pages", label: "Páginas", noun: ["página", "páginas"] },
  { id: "minutes", label: "Tempo", noun: null },
  { id: "books", label: "Livros concluídos", noun: ["livro", "livros"] },
];

const WEEKDAY_NAMES = { seg: "segunda", ter: "terça", qua: "quarta", qui: "quinta", sex: "sexta", "sáb": "sábado", dom: "domingo" };
const MONTH_NAMES = { jan: "janeiro", fev: "fevereiro", mar: "março", abr: "abril", mai: "maio", jun: "junho", jul: "julho", ago: "agosto", set: "setembro", out: "outubro", nov: "novembro", dez: "dezembro" };

const isActive = (item) => item.pages > 0 || item.minutes > 0 || item.books > 0;
const parseDate = (text) => {
  const [year, month, day] = String(text).split("-").map(Number);
  return new Date(year, month - 1, day);
};

/** Índice do primeiro dia (ou mês) que ainda não chegou no período atual; null se o período já acabou. */
function futureIndex(data) {
  if (!data?.is_current) return null;
  const today = new Date();
  if (data.period === "year") return today.getMonth() + 1 < 12 ? today.getMonth() + 1 : null;
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - parseDate(data.start)) / 86400000);
  return days + 1 < data.buckets.length ? days + 1 : null;
}

/** Variação percentual contra o período anterior; só existe quando havia o que comparar. */
function change(current, previous) {
  if (!previous) return null;
  const percent = Math.round(((current - previous) / previous) * 100);
  if (percent === 0) return { tone: "flat", text: "igual" };
  return { tone: percent > 0 ? "up" : "down", text: `${percent > 0 ? "+" : "−"}${Math.abs(percent)}%` };
}

function bestName(period, label, title) {
  if (period === "week") return WEEKDAY_NAMES[label] || label;
  if (period === "year") return MONTH_NAMES[label] || label;
  return `${label} de ${String(title).split(" ")[0].toLowerCase()}`;
}

export default function ProgressPage() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState("week");
  const [metric, setMetric] = useState("pages");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState(null);
  const [previous, setPrevious] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    // O período anterior só alimenta as variações: se falhar, a página segue sem elas.
    const before = offset > -600 ? apiRequest(`/reading-stats/?period=${period}&offset=${offset - 1}`).catch(() => null) : Promise.resolve(null);
    Promise.all([apiRequest(`/reading-stats/?period=${period}&offset=${offset}`), before])
      .then(([result, last]) => {
        if (!active) return;
        setData(result);
        setPrevious(last);
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [period, offset]);

  const config = PERIODS.find((item) => item.id === period);
  const current = METRICS.find((item) => item.id === metric);
  const buckets = data?.buckets || [];
  const totals = data?.totals || { pages: 0, minutes: 0, books: 0 };
  const future = futureIndex(data);
  const elapsed = future ?? buckets.length;
  const activeUnits = buckets.filter(isActive).length;
  const best = buckets.reduce((top, item) => (item[metric] > (top?.[metric] ?? 0) ? item : top), null);
  const empty = !buckets.some(isActive);
  const amount = (value) => (current.noun ? `${formatMetric(metric, value)} ${current.noun[value === 1 ? 0 : 1]}` : formatMetric(metric, value));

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
        <div className="prog-tabs" role="group" aria-label="Período">
          {PERIODS.map((item) => (
            <button type="button" key={item.id} className={period === item.id ? "is-active" : ""} aria-pressed={period === item.id} onClick={() => changePeriod(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {error && <p className="prog-error" role="alert">{error}</p>}

      {data ? (
        <div className={`prog-panel${loading ? " is-loading" : ""}`}>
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

          {/* Os números são as abas: escolher um troca o que o gráfico mostra. */}
          <div className="prog-stats" role="tablist" aria-label="O que mostrar no gráfico">
            {METRICS.map((item) => {
              const delta = change(totals[item.id], previous?.totals?.[item.id]);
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
                  <span className={`prog-stat__delta${delta ? ` is-${delta.tone}` : ""}`} title={delta ? `Em relação ${config.previous}` : undefined}>
                    {delta ? `${delta.text} vs. anterior` : " "}
                  </span>
                </button>
              );
            })}
          </div>

          <div id="progress-chart" role="tabpanel" className={`prog-chart-wrap${buckets.length > 14 ? " is-dense" : ""}`}>
            <ReadingChart key={`${data.title}-${metric}`} items={buckets} metric={metric} unitName={config.unit} futureFrom={future} />
          </div>

          <footer className="prog-foot">
            {empty ? (
              <p>
                Nenhuma leitura neste período. Use o cronômetro ou atualize as páginas de um livro na{" "}
                <button type="button" className="prog-link" onClick={() => navigate("/biblioteca")}>estante</button>.
              </p>
            ) : best && best[metric] > 0 ? (
              <p>Melhor {config.unit}: <em>{bestName(period, best.label, data.title)}</em>, com {amount(best[metric])}.</p>
            ) : (
              <p>Nenhum registro de {current.label.toLowerCase()} neste período.</p>
            )}
            <div className="prog-streak" aria-label={`Leu em ${activeUnits} de ${elapsed} ${config.units}`}>
              <span className="prog-streak__dots" aria-hidden="true">
                {buckets.map((item, index) => (
                  <i key={index} className={future !== null && index >= future ? "is-future" : isActive(item) ? "is-read" : ""} />
                ))}
              </span>
              <span>{activeUnits} de {elapsed} {config.units} com leitura</span>
            </div>
          </footer>
        </div>
      ) : (
        !loading && !error && <p className="prog-muted">Não foi possível carregar seu progresso.</p>
      )}
      {loading && !data && <p className="prog-muted" role="status">Reunindo suas leituras…</p>}
    </section>
  );
}
