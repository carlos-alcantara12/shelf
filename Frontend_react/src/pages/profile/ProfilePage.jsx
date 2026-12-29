import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import { useLibrary } from "@/app/LibraryContext";
import BookCover from "@/components/BookCover";
import ReaderCard from "@/components/ReaderCard";
import AvatarPicker from "@/features/profile/AvatarPicker";
import useAvatar from "@/features/profile/useAvatar";
import { durationText, sessionTime } from "@/features/progress/format";
import { useToast } from "@/app/ToastContext";
import { apiRequest } from "@/lib/api";
import { shareNotice, shareText } from "@/lib/share";
import { achievementsFor, nextRankFor, nextRankText, seedAchievements, statsFromSummary } from "@/lib/achievements";
import { buildCard, RANK_STEPS, rankIndexFor } from "@/lib/readerCard";
import "./profile.css";

const TABS = [
  ["voce", "Você"],
  ["atividades", "Atividades"],
  ["estante", "Estante"],
];
const SHELF_GROUPS = [
  ["READING", "Lendo"],
  ["WANT_TO_READ", "Quero ler"],
  ["READ", "Lidos"],
];
const number = (value) => Number(value || 0).toLocaleString("pt-BR");

/** Perfil em três abas, como uma página pessoal: você (cartão, favoritos, números), atividades e estante. */
export default function ProfilePage() {
  const { username } = useAuth();
  const { entries } = useLibrary();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([id]) => id === params.get("aba")) ? params.get("aba") : "voce";
  const [summary, setSummary] = useState(null);
  const [profile, setProfile] = useState({ status: "loading", data: null });

  useEffect(() => {
    let active = true;
    apiRequest("/reading-stats/?summary=1")
      .then((data) => active && setSummary(data))
      .catch(() => active && setSummary(false));
    apiRequest("/diagnostic/profile/")
      .then((data) => active && setProfile({ status: "ready", data }))
      .catch((error) => active && setProfile({ status: error.status === 404 ? "none" : "error", data: null }));
    return () => {
      active = false;
    };
  }, []);

  const numbers = {
    // Do resumo, que conta livros terminados alguma vez (reler não tira da conta); a estante enquanto carrega.
    books: summary?.books_finished ?? entries.filter((entry) => entry.status === "READ").length,
    hours: Math.round((summary?.minutes || 0) / 60),
    pages: summary?.pages || 0,
  };
  const card = buildCard(numbers);
  const archetype = profile.data?.result?.archetype;

  return (
    <section id="library-content" className="pf" aria-labelledby="profile-title">
      <div className="pf-tabs" role="tablist" aria-label="Seções do perfil">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`pf-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="pf-panel"
            className={tab === id ? "is-active" : ""}
            onClick={() => setParams(id === "voce" ? {} : { aba: id }, { replace: true })}
          >
            {label}
          </button>
        ))}
      </div>

      <header className="pf-hero">
        <AvatarPicker username={username} />
        <div className="pf-hero__body">
          <div className="pf-hero__name">
            <h1 id="profile-title">{username}</h1>
            <span className={`pf-medal pf-medal--${card.id}`}><i aria-hidden="true" />{RANK_STEPS.find((step) => step.id === card.id)?.name}</span>
          </div>
          <p className="pf-hero__type">
            {archetype ? `Leitor ${archetype.label}` : <Link to="/analise">Descobrir meu tipo de leitor</Link>}
          </p>
          <dl className="pf-hero__numbers">
            <div><dt>Livros lidos</dt><dd>{number(numbers.books)}</dd></div>
            <div><dt>Tempo de leitura</dt><dd>{summary ? durationText(summary.minutes) : "–"}</dd></div>
            <div><dt>Sessões</dt><dd>{summary ? number(summary.sessions) : "–"}</dd></div>
            <div><dt>Páginas</dt><dd>{summary ? number(summary.pages) : "–"}</dd></div>
          </dl>
        </div>
      </header>

      <div id="pf-panel" role="tabpanel" aria-labelledby={`pf-tab-${tab}`}>
        {tab === "voce" && <YouTab username={username} card={card} numbers={numbers} summary={summary} profile={profile} />}
        {tab === "atividades" && <ActivityTab username={username} />}
        {tab === "estante" && <ShelfTab entries={entries} />}
      </div>
    </section>
  );
}

/* ---------------------------------- Você ---------------------------------- */

function YouTab({ username, card, numbers, summary, profile }) {
  const { accessToken } = useAuth();
  const avatar = useAvatar(accessToken);
  const result = profile.data?.result;
  const archetype = result?.archetype;
  const nextRank = RANK_STEPS[rankIndexFor(numbers) + 1];

  return (
    <>
      <div className="pf-duo">
        <FavoriteBooks />
        <section className="pf-box" aria-labelledby="pf-ranks-title">
          <h2 id="pf-ranks-title" className="pf-box__title">Patentes</h2>
          <ol className="pf-ranks">
            {RANK_STEPS.map((step) => (
              <li key={step.id} className={`pf-rank pf-rank--${step.id}${step.id === card.id ? " is-current" : ""}`}>
                <span className="pf-rank__dot" aria-hidden="true" />
                <div>
                  <strong>{step.name}</strong>
                  <small>{step.need}</small>
                </div>
                {step.id === card.id && <em>Atual</em>}
              </li>
            ))}
          </ol>
        </section>
      </div>

      <section className="pf-stats" aria-labelledby="pf-stats-title">
        <div className="pf-section-head">
          <h2 id="pf-stats-title">Estatísticas</h2>
          <Link to="/progresso">Ver relatório <span aria-hidden="true">→</span></Link>
        </div>
        {summary === false ? (
          <p className="pf-muted" role="alert">Não deu para carregar os números agora.</p>
        ) : (
          <ul className="pf-stat-grid">
            <Stat icon="flame" label="Dias seguidos" value={summary && number(summary.streak.current)} note={summary?.streak.best > summary?.streak.current ? `recorde de ${summary.streak.best}` : null} />
            <Stat icon="calendar" label="Dias com leitura" value={summary && number(summary.active_days)} />
            <Stat icon="timer" label="Sessões" value={summary && number(summary.sessions)} />
            <Stat icon="clock" label="Sessão média" value={summary && (summary.average_session_minutes ? durationText(summary.average_session_minutes) : "–")} />
            <Stat icon="pages" label="Páginas" value={summary && number(summary.pages)} />
            <Stat icon="hours" label="Horas lidas" value={summary && number(Math.round(summary.minutes / 60))} />
            <Stat icon="book" label="Livros concluídos" value={summary && number(summary.books_finished)} />
            <Stat icon="note" label="Anotações" value={summary && number(summary.notes)} />
          </ul>
        )}
      </section>
      {summary && <Achievements username={username} summary={summary} />}
      <div className="pf-top">
        <div className="pf-card">
          <ReaderCard card={card} title={username} profile={archetype?.label} photo={avatar || ""} tag="Seu cartão" footer="Shelf · Cartão de leitor" />
          <p className="pf-note">
            {nextRank ? (
              <>Próxima patente: <strong>{nextRank.name}</strong>, com {nextRank.books} livros lidos e {nextRank.hours} horas de leitura.</>
            ) : (
              <>Você chegou à patente máxima.</>
            )}
          </p>
        </div>

        <section className="pf-panel" aria-labelledby="pf-type-title">
          <h2 id="pf-type-title" className="pf-panel__title">Tipo de leitor</h2>
          {profile.status === "loading" && <p className="pf-muted" role="status">Carregando…</p>}
          {profile.status === "error" && <p className="pf-muted" role="alert">Não deu para carregar o seu perfil agora.</p>}
          {profile.status === "none" && <p className="pf-muted">Faça o teste na Análise para ver o seu tipo e receber indicações.</p>}
          {archetype && (
            <>
              <p className="pf-type">{archetype.label}</p>
              {result.secondary_archetype && <p className="pf-type__secondary">com traços de {result.secondary_archetype.label}</p>}
              <p className="pf-muted">{archetype.summary}</p>
              {result.top_genres.length > 0 && (
                <ul className="pf-chips" aria-label="Gêneros principais">
                  {result.top_genres.slice(0, 4).map((genre) => <li key={genre.code}>{genre.label}</li>)}
                </ul>
              )}
              <div className="pf-actions">
                <Link className="ds-button ds-button--ghost ds-button--sm" to="/analise">Relatório completo</Link>
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}

/** Conquistas pelo tempo lido, livros, constância e páginas: as alcançadas e o quanto falta nas outras. */
function Achievements({ username, summary }) {
  const stats = useMemo(() => statsFromSummary(summary), [summary]);
  const items = achievementsFor(stats);
  const next = nextRankFor(stats);
  const groups = [...new Set(items.map((item) => item.group))];
  const doneCount = items.filter((item) => item.done).length;

  // Quem abre o perfil já vê as conquistas: o resumo da sessão só comemora as que vierem depois.
  useEffect(() => seedAchievements(username, stats), [username, stats]);
  const { notify } = useToast();
  const rank = RANK_STEPS[rankIndexFor({ books: stats.books, hours: Math.floor(stats.minutes / 60) })];

  async function share(only) {
    const done = only ? [only] : items.filter((item) => item.done);
    const text = only
      ? `Nova conquista no Shelf: ${only.label}.\nPatente ${rank.name}${next ? `, rumo a ${next.name}` : ""}.`
      : [
          `Minhas conquistas no Shelf (${doneCount} de ${items.length}):`,
          ...done.map((item) => `- ${item.label}`),
          `Patente ${rank.name}${next ? `; rumo a ${next.name}, ${nextRankText(next)}` : ""}.`,
        ].join("\n");
    const notice = shareNotice(await shareText({ title: "Conquistas no Shelf", text }));
    if (notice) notify(notice);
  }

  return (
    <section className="pf-ach" aria-labelledby="pf-ach-title">
      <div className="pf-section-head">
        <h2 id="pf-ach-title">Conquistas</h2>
        <span className="pf-ach__head">
          <span className="pf-muted pf-small">{doneCount} de {items.length}</span>
          {doneCount > 0 && (
            <button type="button" className="pf-ach__share" onClick={() => share()}>Compartilhar</button>
          )}
        </span>
      </div>
      {next && (
        <p className="pf-ach__next">
          Rumo a <strong>{next.name}</strong>: {nextRankText(next)}.
        </p>
      )}
      <div className="pf-ach__groups">
        {groups.map((group) => {
          // Em cada grupo: as alcançadas e a próxima meta; as seguintes ficam contadas, não listadas.
          const all = items.filter((item) => item.group === group);
          const nextIndex = all.findIndex((item) => !item.done);
          const shown = nextIndex < 0 ? all : all.slice(0, nextIndex + 1);
          const later = all.length - shown.length;
          return (
          <div key={group} className="pf-ach__group">
            <h3>{group}</h3>
            <ul>
              {shown.map((item) => (
                <li key={item.id} className={`pf-ach__item${item.done ? " is-done" : ""}${item.rank ? ` pf-rank--${item.rank}` : ""}`}>
                  <span className="pf-ach__seal" aria-hidden="true">
                    {item.done ? <svg viewBox="0 0 24 24"><path d="m7 12.5 3.2 3.2L17 9" /></svg> : null}
                  </span>
                  <div>
                    <strong>{item.label}</strong>
                    {item.done ? (
                      <small>
                        {item.rank ? `Conta para ${RANK_STEPS.find((step) => step.id === item.rank)?.name}` : "Alcançada"}
                        {" · "}
                        <button type="button" className="pf-ach__share-one" onClick={() => share(item)} aria-label={`Compartilhar a conquista ${item.label}`}>compartilhar</button>
                      </small>
                    ) : (
                      <>
                        <span className="pf-ach__bar" aria-hidden="true"><i style={{ width: `${Math.round(item.progress * 100)}%` }} /></span>
                        <small>{number(item.value)} de {number(item.goal)} {item.goal === 1 ? item.unit[0] : item.unit[1]}</small>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {later > 0 && <p className="pf-ach__later">+{later} a seguir</p>}
          </div>
          );
        })}
      </div>
    </section>
  );
}

const ICONS = {
  flame: <path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.5 1 2.5 2 3 0-3 0-5.5 1-8.5z" />,
  calendar: <><rect x="4" y="5.5" width="16" height="14.5" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
  timer: <><circle cx="12" cy="13.5" r="7" /><path d="M12 13.5V10M9.5 3.5h5" /></>,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" /></>,
  pages: <><path d="M6 3.5h9l3 3v14H6z" /><path d="M15 3.5v3h3" /></>,
  hours: <><path d="M7 3.5h10M7 20.5h10" /><path d="M8 3.5c0 5 8 5 8 8.5s-8 3.5-8 8.5M16 3.5c0 5-8 5-8 8.5" /></>,
  book: <><path d="M5 4.5h11a3 3 0 0 1 3 3v12H8a3 3 0 0 1-3-3z" /><path d="m9 11 2 2 4-4" /></>,
  note: <><path d="M5 19.5 6 15 15.5 5.5a2.1 2.1 0 0 1 3 3L9 18z" /><path d="M13.5 7.5l3 3" /></>,
};

// Tom de cada número pelo assunto (os mesmos do Início e do relatório).
const STAT_TONE = { flame: "saffron", calendar: "saffron", timer: "terracotta", clock: "terracotta", pages: "moss", hours: "terracotta", book: "wine", note: "plum" };

function Stat({ icon, label, value, note }) {
  return (
    <li className={`pf-stat pf-stat--${STAT_TONE[icon] || "terracotta"}`}>
      <span className="pf-stat__badge" aria-hidden="true"><svg viewBox="0 0 24 24">{ICONS[icon]}</svg></span>
      <strong>{value ?? "–"}</strong>
      <span>{label}</span>
      {note && value != null && <small>{note}</small>}
    </li>
  );
}

/** Três lugares para livros da estante. Ficam salvos na conta (POST/DELETE /library/{id}/favorite/). */
function FavoriteBooks() {
  const navigate = useNavigate();
  const { entries, syncEntry } = useLibrary();
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState("");
  const favorites = useMemo(
    () => entries.filter((entry) => entry.favorite_at).sort((a, b) => a.favorite_at.localeCompare(b.favorite_at)).slice(0, 3),
    [entries],
  );
  const options = entries.filter((entry) => !entry.favorite_at && entry.status !== "WANT_TO_READ");

  async function toggle(entry, on) {
    setBusy(entry.id);
    setError("");
    try {
      syncEntry(await apiRequest(`/library/${entry.id}/favorite/`, { method: on ? "POST" : "DELETE" }));
      setPicking(false);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="pf-box" aria-labelledby="pf-fav-title">
      <h2 id="pf-fav-title" className="pf-box__title">Livros favoritos</h2>
      <ol className="pf-favs">
        {[0, 1, 2].map((slot) => {
          const entry = favorites[slot];
          if (!entry) {
            return (
              <li key={`empty-${slot}`}>
                <button type="button" className="pf-fav pf-fav--empty" onClick={() => setPicking(true)} disabled={!options.length}>
                  <span aria-hidden="true">+</span>
                  Escolher
                </button>
              </li>
            );
          }
          return (
            <li key={entry.id}>
              <button type="button" className="pf-fav" onClick={() => navigate("/biblioteca", { state: { open: entry.id } })} aria-label={`Abrir ${entry.book.title} na estante`}>
                {entry.book.cover_url ? <BookCover url={entry.book.cover_url} alt="" /> : <span className="pf-fav__title">{entry.book.title}</span>}
              </button>
              <button type="button" className="pf-fav__remove" onClick={() => toggle(entry, false)} disabled={busy === entry.id} aria-label={`Tirar ${entry.book.title} dos favoritos`}>×</button>
            </li>
          );
        })}
      </ol>
      <div className="pf-favs__shelf" aria-hidden="true" />
      {!options.length && favorites.length < 3 && <p className="pf-muted pf-small">Livros que você está lendo ou já leu podem entrar aqui.</p>}
      {error && <p className="pf-error" role="alert">{error}</p>}

      {picking && (
        <div className="pf-picker" role="dialog" aria-modal="false" aria-labelledby="pf-picker-title">
          <div className="pf-picker__head">
            <strong id="pf-picker-title">Escolha um favorito</strong>
            <button type="button" onClick={() => setPicking(false)} aria-label="Fechar">×</button>
          </div>
          <ul>
            {options.map((entry) => (
              <li key={entry.id}>
                <button type="button" onClick={() => toggle(entry, true)} disabled={busy === entry.id}>
                  <span className="pf-picker__cover">{entry.book.cover_url ? <BookCover url={entry.book.cover_url} alt="" /> : null}</span>
                  <span className="pf-picker__text"><strong>{entry.book.title}</strong><small>{entry.book.author}</small></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/* ------------------------------- Atividades ------------------------------- */

function momentOfDay(iso) {
  const hour = new Date(iso).getHours();
  if (hour < 5) return "Leitura de madrugada";
  if (hour < 12) return "Leitura da manhã";
  if (hour < 14) return "Leitura no almoço";
  if (hour < 18) return "Leitura da tarde";
  return "Leitura da noite";
}

function ago(iso) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days < 1) return "hoje";
  if (days === 1) return "ontem";
  if (days < 30) return `há ${days} dias`;
  return new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" });
}

function ActivityTab({ username }) {
  const [state, setState] = useState({ status: "loading", items: [] });

  useEffect(() => {
    let active = true;
    apiRequest("/reading-sessions/?recent=20")
      .then((data) => active && setState({ status: "ready", items: data.recent || [] }))
      .catch(() => active && setState({ status: "error", items: [] }));
    return () => {
      active = false;
    };
  }, []);

  if (state.status === "loading") return <p className="pf-muted" role="status">Carregando atividades…</p>;
  if (state.status === "error") return <p className="pf-muted" role="alert">Não deu para carregar as atividades agora.</p>;
  if (!state.items.length) {
    return (
      <div className="pf-empty">
        <p>Nenhuma sessão ainda. Tire um livro da estante e comece a cronometrar.</p>
        <Link className="pf-btn" to="/biblioteca">Ir para a estante</Link>
      </div>
    );
  }
  return (
    <ol className="pf-feed">
      {state.items.map((item) => {
        const pace = item.pages > 0 && item.duration_seconds >= 60 ? Math.round((item.pages * 3600) / item.duration_seconds) : null;
        return (
          <li key={item.id} className="pf-post">
            <span className="pf-post__cover" aria-hidden="true">
              {item.book_info?.cover_url ? <BookCover url={item.book_info.cover_url} alt="" /> : <span>{(item.book_info?.title || "?").slice(0, 1)}</span>}
            </span>
            <div className="pf-post__body">
              <p className="pf-post__meta">{username} · {ago(item.ended_at)}</p>
              <h3>{momentOfDay(item.started_at || item.ended_at)}</h3>
              <p className="pf-post__book">{item.book_info ? `${item.book_info.title} · ${item.book_info.author}` : "Leitura livre"}</p>
              <dl className="pf-post__numbers">
                <div><dt>Tempo</dt><dd>{sessionTime(item.duration_seconds)}</dd></div>
                <div><dt>Páginas</dt><dd>{item.pages ?? "–"}</dd></div>
                {pace && <div><dt>Ritmo</dt><dd>{pace} pág/h</dd></div>}
              </dl>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/* --------------------------------- Estante -------------------------------- */

function ShelfTab({ entries }) {
  const navigate = useNavigate();
  if (!entries.length) {
    return (
      <div className="pf-empty">
        <p>A estante está vazia.</p>
        <Link className="pf-btn" to="/catalogo">Buscar livros</Link>
      </div>
    );
  }
  return (
    <div className="pf-shelves">
      {SHELF_GROUPS.map(([status, label]) => {
        const group = entries.filter((entry) => entry.status === status);
        if (!group.length) return null;
        return (
          <section key={status} aria-labelledby={`pf-shelf-${status}`}>
            <h2 id={`pf-shelf-${status}`} className="pf-box__title">{label} <span>{group.length}</span></h2>
            <ul className="pf-covers">
              {group.map((entry) => {
                const total = entry.book.total_pages;
                const percent = status === "READING" && total ? Math.round(((Number(entry.pages_read) || 0) / total) * 100) : null;
                return (
                  <li key={entry.id}>
                    <button type="button" onClick={() => navigate("/biblioteca", { state: { open: entry.id } })} aria-label={`Abrir ${entry.book.title} na estante`} title={entry.book.title}>
                      {entry.book.cover_url ? <BookCover url={entry.book.cover_url} alt="" /> : <span className="pf-covers__title">{entry.book.title}</span>}
                      {percent !== null && <em>{percent}%</em>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <Link className="pf-btn pf-btn--ghost" to="/biblioteca">Abrir a estante</Link>
    </div>
  );
}
