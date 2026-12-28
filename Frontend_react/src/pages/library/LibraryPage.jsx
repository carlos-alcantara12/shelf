import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useLibrary } from "@/app/LibraryContext";
import { apiRequest } from "@/lib/api";
import { Button } from "@/design-system";
import Bookshelf from "@/features/library/Bookshelf";
import LibraryToolbar from "@/features/library/LibraryToolbar";
import { normalizeCatalogMatch } from "@/lib/books";
import useProfileRecommendations from "@/lib/useProfileRecommendations";
import Recommendations from "@/pages/diagnostic/Recommendations";
import "@/pages/diagnostic/diagnostic.css";
import "./library.css";

const NO_FILTERS = { search: "", status: "" };

function matches(entry, { search, status }) {
  if (status && entry.status !== status) return false;
  if (!search) return true;
  const haystack = normalizeCatalogMatch(`${entry.book.title} ${entry.book.author}`);
  return haystack.includes(normalizeCatalogMatch(search));
}

export default function LibraryPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { entries, loading, loadError, reload, removeEntry } = useLibrary();
  const [filters, setFilters] = useState(NO_FILTERS);
  // Estante vazia: quem já fez o teste vê os livros indicados, não o convite para fazer o teste.
  const isEmpty = !loading && !loadError && entries.length === 0;
  const { profile, books, archetype } = useProfileRecommendations(isEmpty);
  const hasPicks = isEmpty && profile.status === "ready" && Boolean(archetype);
  // Depois de salvar o primeiro indicado a estante deixa de estar vazia; as indicações continuam na tela.
  const [showPicks, setShowPicks] = useState(false);
  useEffect(() => {
    if (hasPicks) setShowPicks(true);
  }, [hasPicks]);
  // "Ler agora" (Início) chega com { open: id }: a estante tira esse livro em 3D e o pedido é apagado
  // do histórico, para não reabrir ao voltar ou recarregar.
  const openId = location.state?.open ?? null;
  const clearOpen = useCallback(() => navigate(location.pathname, { replace: true, state: null }), [navigate, location.pathname]);

  const counts = useMemo(() => {
    const result = { all: entries.length, READING: 0, WANT_TO_READ: 0, READ: 0, PAUSED: 0, ABANDONED: 0 };
    entries.forEach((entry) => {
      result[entry.status] = (result[entry.status] || 0) + 1;
    });
    return result;
  }, [entries]);

  const filtersActive = Boolean(filters.search || filters.status);
  const visible = useMemo(() => entries.filter((entry) => matches(entry, filters)), [entries, filters]);
  const updateFilters = (patch) => setFilters((current) => ({ ...current, ...patch }));

  return (
    <section id="library-content" className="lib" aria-labelledby="library-title" aria-busy={loading}>
      <header className="lib-header">
        <h1 id="library-title">Minha biblioteca</h1>
        <Button onClick={() => navigate("/catalogo")}>＋ Adicionar livro</Button>
      </header>

      {entries.length > 0 && (
        <LibraryToolbar part="search" filters={filters} onChange={updateFilters} counts={counts} active={filtersActive} />
      )}

      {/* A sala da estante: abas e prateleiras sobre o café, de ponta a ponta; o topo continua em linho. */}
      <div className="lib-layout lib-room">
        <div className="lib-main">
          {entries.length > 0 && (
            <LibraryToolbar part="tabs" filters={filters} onChange={updateFilters} counts={counts} active={filtersActive} />
          )}

          {loadError ? (
            <div className="lib-state" role="alert">
              <h2>Não foi possível abrir a sua biblioteca</h2>
              <p>{loadError}</p>
              <Button onClick={() => reload()}>Tentar novamente</Button>
            </div>
          ) : loading && entries.length === 0 ? (
            <div className="lib-shelf lib-shelf--loading" role="status" aria-label="Carregando sua biblioteca">
              <div className="lib-row">
                <div className="lib-row__books">
                  {Array.from({ length: 6 }, (_, index) => (
                    <span className="lib-skeleton" key={index} style={{ "--spine-height": `${190 + (index % 3) * 18}px` }} />
                  ))}
                </div>
                <div className="lib-plank" aria-hidden="true" />
              </div>
            </div>
          ) : entries.length === 0 ? (
            <div className="lib-state" aria-live="polite">
              <h2>Sua estante ainda está vazia</h2>
              {hasPicks ? (
                <p>Comece pelos livros que o teste indicou para um leitor {archetype.label}, logo abaixo, ou procure outro no catálogo.</p>
              ) : (
                <p>Adicione o primeiro livro pelo catálogo. Se quiser, faça também o teste de perfil de leitor.</p>
              )}
              <div className="lib-state__actions">
                <Button onClick={() => navigate("/catalogo")}>Explorar obras</Button>
                {hasPicks ? (
                  <a className="ds-button ds-button--ghost ds-button--md" href="#livros">Ver indicados</a>
                ) : profile.status === "none" && (
                  <Link className="ds-button ds-button--ghost ds-button--md" to="/diagnostico">Descobrir meu perfil</Link>
                )}
              </div>
            </div>
          ) : visible.length === 0 ? (
            <div className="lib-state" aria-live="polite">
              <h2>Nenhum livro corresponde aos filtros</h2>
              <p>Tente outra busca ou remova algum filtro.</p>
              <Button variant="ghost" onClick={() => setFilters(NO_FILTERS)}>Limpar filtros</Button>
            </div>
          ) : (
            <Bookshelf
              key={filters.status}
              entries={visible}
              canReorder={!filtersActive}
              reload={reload}
              openId={openId}
              onOpened={clearOpen}
              onRemove={async (entry) => {
                await apiRequest(`/library/${entry.id}/`, { method: "DELETE" });
                removeEntry(entry.id);
                reload();
              }}
            />
          )}
        </div>

      </div>
      {showPicks && archetype && (
        <div className="lib-picks">
          <Recommendations archetype={archetype} state={books.state} items={books.items} onSaved={reload} />
        </div>
      )}
    </section>
  );
}
