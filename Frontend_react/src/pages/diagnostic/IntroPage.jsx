import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import TopicIcon from "@/components/TopicIcon";
import { Button, Heading } from "@/design-system";
import DiagnosticLayout from "./DiagnosticLayout";
import "./intro.css";

const PICKS_KEY = "shelf:apresentacao-dores";
const NON_READERS = 53;
const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Cada problema de quem lê sem conhecer o próprio perfil tem a sua resposta no resultado do teste.
 * A cor é a do eixo de leitura que resolve o problema (as mesmas cores do resultado).
 */
const PROBLEMS = [
  {
    id: "escuro",
    icon: "compass",
    axis: "var(--axis-S3)",
    title: "Você escolhe no escuro",
    text: "Pela capa, pela lista de mais vendidos ou pela indicação de alguém com outro gosto.",
    fix: "Livros escolhidos pelo seu perfil, cada um com o motivo da indicação.",
  },
  {
    id: "ritmo",
    icon: "gauge",
    axis: "var(--axis-S1)",
    title: "O ritmo do livro não é o seu",
    text: "Quem gosta de trama acelerada se cansa de um clássico lento, e o contrário também.",
    fix: "O seu ritmo, foco e tom de leitura medidos, para saber o que prende você.",
  },
  {
    id: "generico",
    icon: "repeat",
    axis: "var(--axis-S2)",
    title: "As indicações são sempre as mesmas",
    text: "Lojas e algoritmos mostram o que vende, não o que combina com você.",
    fix: "O seu nicho dentro de cada gênero e os leitores famosos que leem como você.",
  },
  {
    id: "pilha",
    icon: "book",
    axis: "var(--axis-S4)",
    title: "Os livros ficam pela metade",
    text: "Cada leitura que não engata deixa a vontade de ler um pouco menor.",
    fix: "Livros no tamanho e no tom que cabem na sua rotina, para terminar o que começa.",
  },
];

const SAMPLE_AXES = [
  { name: "Ritmo", pole: "Acelerado", score: 90, axis: "var(--axis-S1)" },
  { name: "Foco", pole: "Trama", score: 84, axis: "var(--axis-S2)" },
  { name: "Tom", pole: "Sombrio", score: 66, axis: "var(--axis-S3)" },
];

const SPINE_COLORS = ["var(--axis-S1)", "var(--axis-S2)", "var(--axis-S3)", "var(--axis-S4)", "var(--axis-S5)", "#7a4b2e"];
// 100 lombadas: as 47 primeiras são quem leu, as 53 últimas desbotam (quem não leu nenhum livro).
// Alturas e cores fixas, mas sem padrão visível (pseudoaleatório determinístico).
const noise = (seed) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
};
const SPINES = Array.from({ length: 100 }, (_, index) => ({
  height: 64 + Math.floor(noise(index + 1) * 36),
  color: SPINE_COLORS[Math.floor(noise(index + 101) * SPINE_COLORS.length)],
  faded: index >= 100 - NON_READERS,
}));

function readPicks() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PICKS_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter((id) => PROBLEMS.some((problem) => problem.id === id)) : [];
  } catch {
    return [];
  }
}

/** Número que sobe de 0 até o valor (com o movimento reduzido, já aparece pronto). */
function useCountUp(target, { delay = 0, duration = 1300 } = {}) {
  const [value, setValue] = useState(() => (reducedMotion() ? target : 0));
  useEffect(() => {
    if (reducedMotion()) return undefined;
    let frame = 0;
    let startedAt = 0;
    const step = (now) => {
      if (!startedAt) startedAt = now;
      const progress = Math.min(1, (now - startedAt) / duration);
      setValue(Math.round(target * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    const timer = window.setTimeout(() => { frame = requestAnimationFrame(step); }, delay);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [target, delay, duration]);
  return value;
}

/** Estante com 100 livros: os que desbotam são os 53% que não leram nenhum livro. */
function ReadersShelf() {
  const shown = useCountUp(NON_READERS, { delay: 1500, duration: 1400 });
  return (
    <figure className="in-shelf">
      <div className="in-shelf__row" aria-hidden="true">
        {SPINES.map((spine, index) => (
          <span
            key={index}
            className={`in-shelf__spine${spine.faded ? " is-faded" : ""}`}
            style={{ "--h": `${spine.height}%`, "--c": spine.color, "--i": index }}
          />
        ))}
      </div>
      <figcaption className="in-shelf__caption">
        <span className="in-shelf__number" aria-hidden="true">{shown}%</span>
        <span className="in-sr">53%</span>
        <span>
          dos brasileiros não leram nenhum livro nos três meses anteriores à pesquisa{" "}
          <a href="https://www12.senado.leg.br/radio/1/noticia/2024/11/29/pesquisa-aponta-que-mais-da-metade-dos-brasileiros-nao-le-livros" target="_blank" rel="noreferrer">
            Retratos da Leitura no Brasil
          </a>{" "}
          (2024). Pela primeira vez, são a maioria.
        </span>
      </figcaption>
    </figure>
  );
}

function ProblemsPart({ picks, toggle, onNext }) {
  return (
    <section className="in-part" aria-labelledby="in-problems-title">
      <div className="in-hero">
        <Heading level={1} size="h1" id="in-problems-title" className="in-title" tabIndex={-1}>
          Ler fica difícil quando você não sabe <span className="in-mark">o que combina com você</span>
        </Heading>
        <ReadersShelf />
      </div>

      <fieldset className="in-problems">
        <legend className="in-question">O que acontece com você?</legend>
        <div className="in-problems__grid">
          {PROBLEMS.map((problem, index) => (
            <label key={problem.id} className="in-problem" style={{ "--axis": problem.axis, "--i": index }}>
              <input type="checkbox" checked={picks.includes(problem.id)} onChange={() => toggle(problem.id)} />
              <span className="in-problem__icon" aria-hidden="true"><TopicIcon name={problem.icon} /></span>
              <span className="in-problem__title">{problem.title}</span>
              <span className="in-problem__text">{problem.text}</span>
              <span className="in-problem__box" aria-hidden="true" />
            </label>
          ))}
        </div>
      </fieldset>

      <div className="in-actions">
        <Button className="in-cta" onClick={onNext}>
          Continuar
          {picks.length > 0 && (
            <>
              <span key={picks.length} className="in-cta__count" aria-hidden="true">{picks.length}</span>
              <span className="in-sr">({picks.length} {picks.length === 1 ? "marcado" : "marcados"})</span>
            </>
          )}
        </Button>
      </div>
    </section>
  );
}

function SampleCard() {
  const cardRef = useRef(null);
  const match = useCountUp(88, { delay: 500 });
  const twin = useCountUp(86, { delay: 1300 });

  // O cartão inclina de leve com o ponteiro, como os cartões da página inicial.
  function tilt(event) {
    const card = cardRef.current;
    if (!card || reducedMotion() || event.pointerType !== "mouse") return;
    const box = card.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    card.style.setProperty("--tilt-x", `${(-y * 8).toFixed(2)}deg`);
    card.style.setProperty("--tilt-y", `${(x * 10).toFixed(2)}deg`);
    card.style.setProperty("--glare-x", `${((x + 0.5) * 100).toFixed(0)}%`);
    card.style.setProperty("--glare-y", `${((y + 0.5) * 100).toFixed(0)}%`);
  }
  function reset() {
    const card = cardRef.current;
    if (!card) return;
    card.style.setProperty("--tilt-x", "0deg");
    card.style.setProperty("--tilt-y", "0deg");
  }

  return (
    <aside className="in-sample-wrap" aria-label="Exemplo de resultado">
      <div className="in-sample" ref={cardRef} onPointerMove={tilt} onPointerLeave={reset}>
        <p className="in-sample__label">Exemplo de resultado</p>
        <p className="in-sample__type">Maratonista</p>
        <p className="in-sample__match"><span aria-hidden="true">{match}</span><span className="in-sr">88</span>% compatível</p>
        <ul className="in-sample__axes">
          {SAMPLE_AXES.map((axis, index) => (
            <li key={axis.name} style={{ "--axis": axis.axis, "--score": `${axis.score}%`, "--i": index }}>
              <span>{axis.name}</span>
              <span className="in-sample__pole">{axis.pole}</span>
              <span className="in-sample__track" aria-hidden="true"><b /></span>
            </li>
          ))}
        </ul>
        <ul className="in-sample__genres">
          {["Mistério e suspense", "Terror", "Thriller psicológico"].map((genre, index) => (
            <li key={genre} style={{ "--i": index }}>{genre}</li>
          ))}
        </ul>
        <div className="in-sample__twin">
          <span className="in-sample__avatar" aria-hidden="true">SK</span>
          <p>
            <span>Leitor famoso mais parecido</span>
            <strong>Stephen King</strong>
            <em><span aria-hidden="true">{twin}</span><span className="in-sr">86</span>% compatível</em>
            <em>Indica Eu sou a lenda</em>
          </p>
        </div>
      </div>
    </aside>
  );
}

function SolutionPart({ picks, onBack, onStart }) {
  const chosen = PROBLEMS.filter((problem) => picks.includes(problem.id));
  const shown = chosen.length ? chosen : PROBLEMS;
  return (
    <section className="in-solution" aria-labelledby="in-solution-title">
      <div className="in-solution__main">
        <Heading level={1} size="h1" id="in-solution-title" className="in-title" tabIndex={-1}>
          O teste mostra <span className="in-mark">que tipo de leitor você é</span> e o que ler a seguir
        </Heading>

        <div className="in-fixes">
          <h2 className="in-fixes__heading">{chosen.length ? "Para o que você marcou" : "O que o teste resolve"}</h2>
          <ul>
            {shown.map((problem, index) => (
              <li key={problem.id} style={{ "--axis": problem.axis, "--i": index }}>
                <span className="in-fixes__icon" aria-hidden="true"><TopicIcon name={problem.icon} /></span>
                <span className="in-fixes__problem">{problem.title}</span>
                <span className="in-fixes__answer">{problem.fix}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="in-actions">
          <Button className="in-cta" onClick={onStart}>Fazer o teste</Button>
          <Button variant="ghost" onClick={onBack}>Voltar</Button>
        </div>
      </div>
      <SampleCard />
    </section>
  );
}

/**
 * Apresentação antes do teste, no fluxo de quem entra no site e cria a conta:
 * primeiro os problemas de ler sem conhecer o próprio perfil, depois o teste como solução.
 */
export default function IntroPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const solution = params.get("etapa") === "solucao";
  const [picks, setPicks] = useState(readPicks);
  const topRef = useRef(null);

  useEffect(() => {
    sessionStorage.setItem(PICKS_KEY, JSON.stringify(picks));
  }, [picks]);

  // Cada parte começa do topo, com o foco no título (leitores de tela anunciam a mudança).
  useEffect(() => {
    window.scrollTo({ top: 0 });
    topRef.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, [solution]);

  function toggle(id) {
    setPicks((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  return (
    <DiagnosticLayout wide>
      <div className={`in${solution ? " in--solution" : ""}`} ref={topRef} key={solution ? "solucao" : "problema"}>
        {solution ? (
          <SolutionPart picks={picks} onBack={() => setParams({})} onStart={() => navigate("/diagnostico")} />
        ) : (
          <ProblemsPart picks={picks} toggle={toggle} onNext={() => setParams({ etapa: "solucao" })} />
        )}
      </div>
    </DiagnosticLayout>
  );
}
