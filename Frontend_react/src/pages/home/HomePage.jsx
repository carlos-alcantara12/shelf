import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import BookCover from "@/components/BookCover";
import GoalGauge from "@/features/progress/GoalGauge";
import MonthCalendar from "@/features/progress/MonthCalendar";
import { dailyGoal, hasReading, metGoal, todayIndex } from "@/features/progress/days";
import { durationText, sessionTime } from "@/features/progress/format";
import { useAuth } from "@/app/AuthContext";
import { useLibrary } from "@/app/LibraryContext";
import { useReadingSession } from "@/app/ReadingSessionContext";
import { apiRequest } from "@/lib/api";
import { formatDuration } from "@/lib/books";
import ReaderCard from "@/components/ReaderCard";
import useAvatar from "@/features/profile/useAvatar";
import { buildCard } from "@/lib/readerCard";
import "./home.css";

const number = (value) => Number(value).toLocaleString("pt-BR");
const plural = (value, one, many) => `${number(value)} ${value === 1 ? one : many}`;
const DAY_LETTERS = ["S", "T", "Q", "Q", "S", "S", "D"];

function greeting(hour) {
  if (hour < 5) return "Boa madrugada";
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

/** "hoje", "ontem", "seg., 21 dez." */
function whenText(iso) {
  const date = new Date(iso);
  const today = new Date();
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(date.getFullYear(), date.getMonth(), date.getDate())) / 86400000);
  if (days === 0) return `hoje, ${date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  if (days === 1) return "ontem";
  return date.toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" });
}

/**
 * Visualizar: o resumo do dia em uma tela, com o cartão de leitor. Metas de hoje e da semana, o livro em andamento (com a sessão ao vivo,
 * se houver), as últimas sessões com páginas e ritmo, o mês em calendário.
 */
export default function HomePage() {
  const { username, accessToken } = useAuth();
  const avatar = useAvatar(accessToken);
  const navigate = useNavigate();
  const { entries } = useLibrary();
  const { session, elapsed, stop, review } = useReadingSession();
  const [week, setWeek] = useState(null);
  const [month, setMonth] = useState(null);
  const [goal, setGoal] = useState(null);
  const [recent, setRecent] = useState([]);
  const [overview, setOverview] = useState(null);
  const [readerType, setReaderType] = useState(null);
  const [featuredId, setFeaturedId] = useState(null);
  const [stopping, setStopping] = useState(false);

  // Recarrega quando uma sessão começa, termina ou tem o resumo fechado (os números do dia mudam).
  const sessionKey = `${session?.id ?? "none"}-${review?.id ?? "none"}`;
  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest("/reading-stats/?period=week"),
      apiRequest("/reading-stats/?period=month"),
      apiRequest("/reading-goal/"),
      apiRequest("/reading-sessions/?recent=4"),
      apiRequest("/reading-stats/?summary=1"),
    ])
      .then(([weekData, monthData, goalData, sessions, stats]) => {
        if (!active) return;
        setWeek(weekData);
        setMonth(monthData);
        setGoal(goalData);
        setRecent(sessions.recent || []);
        setOverview(stats);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [sessionKey]);

  // Tipo de leitor do teste, escrito no cartão (sem teste feito, o cartão sai sem ele).
  useEffect(() => {
    let active = true;
    apiRequest("/diagnostic/profile/")
      .then((data) => active && setReaderType(data?.result?.archetype?.label || null))
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const reading = useMemo(() => entries.filter((entry) => entry.status === "READING"), [entries]);
  // Livro em destaque: o da sessão ativa, o escolhido aqui, o da última sessão ou o primeiro em leitura.
  const featured =
    entries.find((entry) => session && entry.book.id === session.book) ||
    reading.find((entry) => entry.id === featuredId) ||
    reading.find((entry) => entry.book.id === recent[0]?.book) ||
    reading[0] ||
    null;

  const daily = dailyGoal(goal);
  const unitWords = daily?.unit === "PAGES" ? ["página", "páginas"] : ["minuto", "minutos"];
  const formatGoal = (value) => (daily?.unit === "PAGES" ? number(value) : durationText(value));
  const key = daily?.unit === "PAGES" ? "pages" : "minutes";
  const todayBucket = week?.buckets?.[todayIndex()];
  // A sessão em andamento já conta no medidor de hoje (só quando a meta é em minutos).
  const live = session && key === "minutes" ? Math.floor(elapsed / 60) : 0;
  const todayValue = (todayBucket?.[key] || 0) + live;
  const weekValue = (week?.totals?.[key] || 0) + live;
  const readDays = month ? month.buckets.filter(hasReading).length : 0;
  const goalDays = month && daily ? month.buckets.filter((day) => metGoal(day, daily)).length : 0;

  const numbers = useMemo(
    () => ({ books: entries.filter((entry) => entry.status === "READ").length, hours: Math.round((overview?.minutes || 0) / 60), pages: overview?.pages || 0 }),
    [entries, overview],
  );
  const card = buildCard(numbers);

  const now = new Date();
  const dateText = now.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const monthName = now.toLocaleDateString("pt-BR", { month: "long" });
  const streak = week?.streak || { current: 0, best: 0, read_today: false };

  async function endSession() {
    setStopping(true);
    try {
      await stop();
    } finally {
      setStopping(false);
    }
  }

  return (
    <section id="library-content" className="home" aria-labelledby="home-title">
      <header className="home-header">
        <div>
          <p className="home-eyebrow">{dateText}</p>
          <h1 id="home-title">{greeting(now.getHours())}{username ? <>, <em>{username}</em></> : null}.</h1>
        </div>
      </header>

      <div className="home-grid">
        <div className="home-main">
          {/* ---------- Metas ---------- */}
          <section className="home-card home-goals" aria-labelledby="home-goals-title">
            <div className="home-card__head">
              <h2 id="home-goals-title">Metas de leitura</h2>
              <Link className="home-mini-link" to="/progresso">Ajustar</Link>
            </div>
            <ol className="home-week" aria-label="Dias desta semana">
              {(week?.buckets || Array.from({ length: 7 }, () => ({ pages: 0, minutes: 0, books: 0 }))).map((day, index) => {
                const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - todayIndex() + index);
                const isToday = index === todayIndex();
                const met = metGoal(day, daily);
                const read = hasReading(day);
                return (
                  <li key={index} className={`${met ? "is-met" : read ? "is-read" : ""}${isToday ? " is-today" : ""}${index > todayIndex() ? " is-future" : ""}`}>
                    <span>{DAY_LETTERS[index]}</span>
                    <strong aria-label={`${date.getDate()}${met ? ", meta batida" : read ? ", leu" : ""}`}>{date.getDate()}</strong>
                  </li>
                );
              })}
            </ol>
            {daily?.daily ? (
              <div className="home-gauges">
                <GoalGauge
                  label="Hoje"
                  value={todayValue}
                  target={daily.daily}
                  format={formatGoal}
                  caption={todayValue >= daily.daily ? "meta batida" : `faltam ${plural(daily.daily - todayValue, unitWords[0], unitWords[1])}`}
                />
                <GoalGauge
                  label="Semana"
                  value={weekValue}
                  target={daily.daily * 7}
                  format={formatGoal}
                  caption={weekValue >= daily.daily * 7 ? "meta batida" : `faltam ${formatGoal(daily.daily * 7 - weekValue)}`}
                />
              </div>
            ) : (
              <p className="home-muted">Defina uma meta diária no relatório para acompanhar o dia aqui.</p>
            )}
          </section>

          {/* ---------- Continue lendo ---------- */}
          <section className="home-card home-reading" aria-labelledby="home-reading-title">
            <div className="home-card__head">
              <h2 id="home-reading-title">{session ? "Lendo agora" : "Continue lendo"}</h2>
              <Link className="home-mini-link" to="/biblioteca">Estante</Link>
            </div>
            {featured ? (
              <ContinueReading
                entry={featured}
                running={Boolean(session && session.book === featured.book.id)}
                elapsed={elapsed}
                stopping={stopping}
                onOpen={() => navigate("/biblioteca", { state: { open: featured.id } })}
                onStop={endSession}
              />
            ) : (
              <div className="home-empty">
                <p>Nenhum livro em leitura agora.</p>
                <Link className="home-btn" to="/catalogo">Escolher um livro</Link>
              </div>
            )}
            {reading.length > 1 && !session && (
              <div className="home-also">
                <span>Também lendo</span>
                <ul>
                  {reading.filter((entry) => entry.id !== featured?.id).slice(0, 6).map((entry) => (
                    <li key={entry.id}>
                      <button type="button" onClick={() => setFeaturedId(entry.id)} aria-label={`Mostrar ${entry.book.title}`} title={entry.book.title}>
                        {entry.book.cover_url ? <BookCover url={entry.book.cover_url} alt="" /> : <span>{entry.book.title.slice(0, 1)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* ---------- Últimas sessões ---------- */}
          <section className="home-card" aria-labelledby="home-sessions-title">
            <div className="home-card__head">
              <h2 id="home-sessions-title">Últimas sessões</h2>
            </div>
            {recent.length ? (
              <ul className="home-sessions">
                {recent.map((item) => {
                  const pace = item.pages > 0 && item.duration_seconds >= 60 ? Math.round((item.pages * 3600) / item.duration_seconds) : null;
                  return (
                    <li key={item.id}>
                      <span className="home-sessions__cover" aria-hidden="true">
                        {item.book_info?.cover_url ? <BookCover url={item.book_info.cover_url} alt="" /> : <span>{(item.book_info?.title || "?").slice(0, 1)}</span>}
                      </span>
                      <span className="home-sessions__text">
                        <strong>{item.book_info?.title || "Leitura livre"}</strong>
                        <span>{whenText(item.ended_at)}</span>
                      </span>
                      <span className="home-sessions__numbers">
                        <strong>{sessionTime(item.duration_seconds)}</strong>
                        <span>
                          {item.pages === null ? "páginas não informadas" : `${plural(item.pages, "página", "páginas")}${pace ? ` · ${pace} pág/h` : ""}`}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="home-muted">Suas sessões cronometradas aparecem aqui, com páginas lidas e ritmo.</p>
            )}
          </section>
        </div>

        <aside className="home-side" aria-label="Resumo do mês">
          <section className="home-reader" aria-label="Seu cartão de leitor">
            <ReaderCard card={card} title={username} profile={readerType} photo={avatar || ""} tag="Seu cartão" footer="Shelf · Cartão de leitor" />
          </section>

          <section className="home-card home-streak">
            <p className="home-streak__number">{number(streak.current)}</p>
            <div>
              <strong>{streak.current === 1 ? "dia seguido" : "dias seguidos"}</strong>
              <span>
                {streak.read_today ? "Hoje já conta." : streak.current ? "Leia hoje para manter a sequência." : "Comece hoje uma sequência."}
                {streak.best > streak.current ? ` Recorde: ${streak.best}.` : ""}
              </span>
            </div>
          </section>

          <section className="home-card" aria-labelledby="home-month-title">
            <div className="home-card__head">
              <h2 id="home-month-title"><span className="home-cap">{monthName}</span> · {plural(readDays, "dia", "dias")} com leitura</h2>
            </div>
            {month ? (
              <MonthCalendar year={now.getFullYear()} month={now.getMonth()} days={month.buckets} goal={daily} />
            ) : (
              <p className="home-muted" role="status">Carregando o mês…</p>
            )}
            {goalDays > 0 && <p className="home-muted home-month-note">{plural(goalDays, "dia", "dias")} com a meta batida.</p>}
          </section>
        </aside>
      </div>
    </section>
  );
}

function ContinueReading({ entry, running, elapsed, stopping, onOpen, onStop }) {
  const { paused, pause, resume, showBigClock } = useReadingSession();
  // Com o relógio deste cartão na tela, o mini cronômetro não aparece no Início.
  useEffect(() => (running ? showBigClock() : undefined), [running, showBigClock]);
  const total = entry.book.total_pages;
  const page = Number(entry.pages_read) || 0;
  const percent = total ? Math.round((page / total) * 100) : null;
  return (
    <div className={`home-book${running ? " is-running" : ""}`}>
      <button type="button" className="home-book__cover" onClick={onOpen} aria-label={`Abrir ${entry.book.title}`}>
        {entry.book.cover_url ? <BookCover url={entry.book.cover_url} alt="" /> : <span>{entry.book.title.slice(0, 1)}</span>}
        {percent !== null && <em>{percent}%</em>}
      </button>
      <div className="home-book__body">
        <h3>{entry.book.title}</h3>
        <p className="home-book__author">{entry.book.author}</p>
        {total ? (
          <div className="home-book__progress">
            <div className="home-bar" role="progressbar" aria-label="Progresso no livro" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ width: `${percent}%` }} /></div>
            <span>pág. {number(page)} de {number(total)}{total > page ? ` · faltam ${number(total - page)}` : ""}</span>
          </div>
        ) : (
          <p className="home-muted">pág. {number(page)}</p>
        )}
        {running ? (
          <div className="home-book__live">
            <span className={`home-book__clock${paused ? " is-paused" : ""}`} role="timer" aria-live="off">{formatDuration(elapsed)}{paused ? " · pausada" : ""}</span>
            <button type="button" className="home-btn home-btn--ghost" disabled={stopping} onClick={() => (paused ? resume() : pause()).catch(() => {})}>{paused ? "Retomar" : "Pausar"}</button>
            <button type="button" className="home-btn" disabled={stopping} onClick={onStop}>{stopping ? "Encerrando…" : "Encerrar sessão"}</button>
          </div>
        ) : (
          <div className="home-book__actions">
            <button type="button" className="home-btn" onClick={onOpen}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" /></svg>
              Ler agora
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
