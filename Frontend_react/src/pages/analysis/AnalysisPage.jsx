import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import ProfileReport from "@/pages/diagnostic/ProfileReport";
import { apiRequest } from "@/lib/api";
import { answeredCount, clearDraft, fetchRecommendations, isEarlyProfile, LEVELS, loadDraft, saveDraft } from "@/lib/diagnostic";
import "@/pages/diagnostic/diagnostic.css";
import "./analysis.css";

/**
 * Análise: o resultado do teste de leitor (tipo, gêneros e relatório completo) e a opção de refazer o teste.
 * Sem resultado salvo, mostra os níveis para fazer o teste pela primeira vez.
 */
export default function AnalysisPage() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState({ status: "loading", data: null });
  const [books, setBooks] = useState({ state: "idle", items: [] });
  const [choosing, setChoosing] = useState(false);
  // Teste respondido neste navegador e ainda não salvo: sem este aviso, quem sai do resultado
  // sem salvar volta aqui e vê o convite como se nunca tivesse feito o teste.
  const pendingAnswers = useMemo(() => answeredCount(loadDraft()), []);

  useEffect(() => {
    let active = true;
    apiRequest("/diagnostic/profile/")
      .then((data) => active && setProfile({ status: "ready", data }))
      .catch((error) => active && setProfile({ status: error.status === 404 ? "none" : "error", data: null }));
    return () => {
      active = false;
    };
  }, []);

  const answersKey = profile.data ? JSON.stringify(profile.data.answers) : "";
  useEffect(() => {
    if (!answersKey) return undefined;
    const controller = new AbortController();
    setBooks({ state: "loading", items: [] });
    fetchRecommendations({ answers: JSON.parse(answersKey) }, controller.signal)
      .then((data) => setBooks({ state: "ready", items: data.items }))
      .catch((error) => {
        if (error.name !== "AbortError") setBooks({ state: "error", items: [] });
      });
    return () => controller.abort();
  }, [answersKey]);

  const result = profile.data?.result;
  const archetype = result?.archetype;
  const answered = profile.data ? Object.keys(profile.data.answers || {}).length : 0;

  /** Refazer começa do zero; a primeira vez também. */
  function startTest(level) {
    clearDraft();
    saveDraft({ level, answers: {}, step: null });
    navigate("/diagnostico/perguntas");
  }

  const levels = (
    <ul className="an-levels">
      {LEVELS.map((item) => (
        <li key={item.level} className={`an-level${item.recommended ? " is-recommended" : ""}`}>
          <p className="an-level__title">{item.title}</p>
          <p className="an-level__count"><strong>{item.questions}</strong> perguntas</p>
          <p className="an-level__time">{item.time}</p>
          <button type="button" className="an-level__button" onClick={() => startTest(item.level)} aria-label={`Começar o teste ${item.title.toLowerCase()}, ${item.questions} perguntas`}>
            Começar o teste
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <section id="library-content" className="an" aria-labelledby="analysis-title" aria-busy={profile.status === "loading"}>
      <h1 id="analysis-title">Análise</h1>

      {profile.status === "loading" && <p className="an-muted" role="status">Carregando o seu resultado…</p>}
      {profile.status === "error" && <p className="an-muted" role="alert">Não deu para carregar o seu resultado agora.</p>}

      {pendingAnswers > 0 && profile.status !== "loading" && (
        <aside className="an-pending" aria-label="Teste não salvo">
          <span className="an-pending__badge" aria-hidden="true">!</span>
          <p>
            <strong>Você tem um teste não salvo.</strong>
            <span>{pendingAnswers === 1 ? "1 resposta" : `${pendingAnswers} respostas`} guardadas neste navegador. Veja o resultado e salve no seu perfil.</span>
          </p>
          <button type="button" className="an-pending__button" onClick={() => navigate("/diagnostico/resultado")}>Ver e salvar</button>
        </aside>
      )}

      {profile.status === "none" && (
        <section className="an-box" aria-labelledby="an-start-title">
          <h2 id="an-start-title">Que tipo de leitor é você?</h2>
          <p className="an-muted">Faça o teste para ver o seu tipo, os gêneros que combinam com você e indicações de livros.</p>
          {levels}
        </section>
      )}

      {archetype && (
        <>
          <section className="an-result" aria-labelledby="an-type-title">
            <div className="an-result__body">
              <p className="an-result__eyebrow" id="an-type-title">Seu tipo de leitor</p>
              <div className="an-result__headline">
                <p className="an-result__type">{archetype.label}</p>
                {isEarlyProfile(result) ? (
                  <span className="an-match" title="Responda mais perguntas para ver a compatibilidade">Perfil inicial</span>
                ) : Number.isFinite(archetype.match) && (
                  <span className="an-match" aria-label={`${archetype.match}% de compatibilidade`}>
                    <b>{archetype.match}%</b> compatível
                  </span>
                )}
              </div>
              {result.secondary_archetype && <p className="an-result__secondary">com traços de {result.secondary_archetype.label}</p>}
              <p className="an-result__summary">{archetype.description}</p>
              {archetype.reading_tip && (
                <p className="an-result__tip">
                  <strong>Dica de leitura:</strong> {archetype.reading_tip}
                </p>
              )}
              {(result.top_genres.length > 0 || result.niches?.length > 0) && (
                <ul className="an-chips" aria-label="Gêneros e nichos principais">
                  {result.top_genres.slice(0, 4).map((genre) => <li key={genre.code}>{genre.label}</li>)}
                  {result.niches?.map((niche) => <li key={niche.id} className="is-niche">{niche.label}</li>)}
                </ul>
              )}
            </div>
            {result.readers?.[0] && (
              <a className="an-twin" href="#leitores">
                <span className="an-twin__kicker">Leitor mais compatível</span>
                <span className="an-twin__name">{result.readers[0].name}</span>
                <span className="an-twin__match"><b>{result.readers[0].match}%</b> compatível</span>
                <span className="an-twin__book">Indica: {result.readers[0].book.title}</span>
              </a>
            )}
            <div className="an-redo">
              <p>{answered} {answered === 1 ? "resposta" : "respostas"} no resultado atual.</p>
              <button type="button" className="an-redo__button" aria-expanded={choosing} aria-controls="an-redo-levels" onClick={() => setChoosing((open) => !open)}>
                {choosing ? "Cancelar" : "Refazer o teste"}
              </button>
            </div>
          </section>

          {choosing && (
            <section id="an-redo-levels" className="an-box" aria-labelledby="an-redo-title">
              <h2 id="an-redo-title">Refazer o teste</h2>
              <p className="an-muted">As respostas começam do zero. O resultado novo substitui este quando você salvar.</p>
              {levels}
            </section>
          )}

          <div className="dg dg--embedded">
            <ProfileReport result={result} books={books} hideHero catalogLinks />
          </div>
        </>
      )}
    </section>
  );
}
