import { useEffect, useRef, useState } from "react";
import { Button } from "@/design-system";
import hobbitCover from "@/assets/o-hobbit-cover.jpg";
import "./hobbit-book.css";

/*
 * Livro em 3D que abre e é folheado conforme o scroll (O Hobbit, com um resumo em 5 páginas).
 *
 * Técnica (referências: Chrometober/web.dev, "flippable book" do Chrome Developers, guia de
 * scrollytelling do Chrome): uma seção alta com um palco `position: sticky`; cada folha é um elemento
 * `preserve-3d` com frente e verso, girando em `rotateY` de 0 a -180° ao redor da lombada. O progresso do
 * scroll é lido num único `requestAnimationFrame` e escrito direto no estilo (sem re-renderizar o React).
 * Com "reduzir movimento" ligado (WCAG 2.3.3), o livro dá lugar às mesmas páginas em texto corrido.
 *
 * Os resumos são escritos para o Shelf (não reproduzem o texto da obra).
 */

const PAGES = [
  {
    part: "I",
    title: "Uma visita inesperada",
    tagline: "Onde tudo começa",
    text: "Bilbo Bolseiro é um hobbit que ama a tranquilidade do Condado, o chá da tarde e a ausência de surpresas. Até o dia em que o mago Gandalf aparece, seguido por treze anões liderados por Thorin Escudo-de-Carvalho. O plano deles é ousado: atravessar o mundo para recuperar Erebor, o reino sob a Montanha Solitária, e o tesouro tomado pelo dragão Smaug. Para espanto de todos, inclusive dele mesmo, Bilbo é contratado como o “ladrão” da expedição.",
  },
  {
    part: "II",
    title: "Trolls, Valfenda e um anel",
    tagline: "A estrada se abre",
    text: "Na estrada, o grupo quase vira jantar de três trolls, salvo por Gandalf, que os distrai até o amanhecer transformá-los em pedra. Em Valfenda, Elrond revela as letras lunares escondidas no mapa de Thorin. Nas Montanhas Sombrias, todos são capturados por orcs. Perdido nos túneis, Bilbo encontra um anel caído e a criatura Gollum, que o desafia para um jogo de adivinhas. Bilbo vence, escapa invisível graças ao anel e reencontra os companheiros.",
  },
  {
    part: "III",
    title: "A Floresta Sombria",
    tagline: "Coragem no escuro",
    text: "Perseguidos por wargs, os viajantes são resgatados pelas águias e acolhidos por Beorn, que pode tomar a forma de um urso. Gandalf parte para outra missão, e a companhia entra sozinha na Floresta Sombria. Ali, aranhas gigantes prendem os anões em teias, e é Bilbo, armado com sua pequena espada Ferroada, quem os liberta. Logo depois, os elfos da floresta aprisionam o grupo, e o hobbit planeja uma fuga engenhosa: descer o rio escondidos em barris até a Cidade do Lago.",
  },
  {
    part: "IV",
    title: "O dragão desperta",
    tagline: "Diante de Smaug",
    text: "Na Montanha Solitária, a porta secreta só se revela com a última luz do Dia de Durin. Bilbo desce sozinho até o salão do tesouro e conversa com Smaug, um dragão vaidoso e astuto, descobrindo um ponto desprotegido em seu peito. Furioso com o roubo de uma taça, Smaug voa para destruir a Cidade do Lago. Lá, o arqueiro Bard, avisado do ponto fraco, dispara sua flecha negra e derruba o dragão, que cai sobre as águas.",
  },
  {
    part: "V",
    title: "Lá e de volta outra vez",
    tagline: "O que fica da jornada",
    text: "Com Smaug morto, Thorin é tomado pela cobiça e se recusa a dividir o tesouro, sobretudo a preciosa Pedra Arken. Bilbo a entrega a Bard e ao rei elfo para tentar evitar uma guerra. Quando orcs e wargs atacam, anões, elfos e homens se unem na Batalha dos Cinco Exércitos, com a ajuda das águias e de Beorn. Thorin, ferido, faz as pazes com Bilbo antes de morrer. O hobbit volta para casa com pouco ouro, um anel misterioso e um coração transformado.",
  },
];

// Folhas: a capa e as páginas 1 a 4 viram; a página 5 fica à direita no fim.
const STEPS = PAGES.length; // abrir a capa + 4 viradas
const HOLD = 0.9; // os últimos 10% do scroll mantêm a última página parada

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

function Cover() {
  return (
    <div className="hb-cover">
      <img src={hobbitCover} alt="" draggable="false" />
    </div>
  );
}

/** Verso da capa: guarda de papel com a borda da capa dobrada para dentro, como num livro de capa dura. */
function Endpaper() {
  return (
    <div className="hb-endpaper" aria-hidden="true">
      <div className="hb-endpaper__sheet">
        <span className="hb-endpaper__rule" />
        <p className="hb-endpaper__kicker">Shelf apresenta</p>
        <p className="hb-endpaper__title">O Hobbit</p>
        <p className="hb-endpaper__author">J.R.R. Tolkien</p>
        <span className="hb-endpaper__rule" />
        <p className="hb-endpaper__note">Um resumo em cinco páginas</p>
      </div>
    </div>
  );
}

const HEADLINE = ["Tenha", "uma", "experiência", "inspiradora."];

function SummaryPage({ page, index }) {
  return (
    <article className="hb-page__content" aria-label={`Página ${index + 1} de ${PAGES.length}: ${page.title}`}>
      <p className="hb-page__kicker">Parte {page.part}</p>
      <h3>{page.title}</h3>
      <p className="hb-page__text">{page.text}</p>
      <span className="hb-page__folio" aria-hidden="true">{index + 1}</span>
    </article>
  );
}

/** Verso de uma folha (página da esquerda): abertura da próxima parte, só decorativa. */
function Opener({ page }) {
  return (
    <div className="hb-page__opener" aria-hidden="true">
      <span className="hb-page__ornament">❦</span>
      <strong>{page.part}</strong>
      <em>{page.tagline}</em>
    </div>
  );
}

export default function HobbitBook({ onStart, ctaLabel }) {
  const reduced = usePrefersReducedMotion();
  const sectionRef = useRef(null);
  const bookRef = useRef(null);
  const leafRefs = useRef([]);
  const [shown, setShown] = useState(false); // a frase anima ao entrar na tela

  useEffect(() => {
    const section = sectionRef.current;
    if (!section || shown) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setShown(true);
    }, { threshold: 0.01, rootMargin: "0px 0px -35% 0px" });
    observer.observe(section);
    return () => observer.disconnect();
  }, [shown, reduced]);

  useEffect(() => {
    if (reduced) return undefined;
    let frame = 0;

    const update = () => {
      frame = 0;
      const section = sectionRef.current;
      if (!section) return;
      const box = section.getBoundingClientRect();
      const travel = box.height - window.innerHeight;
      const progress = travel > 0 ? clamp01(-box.top / travel) : 0;
      const steps = clamp01(progress / HOLD) * STEPS;

      leafRefs.current.forEach((leaf, index) => {
        if (!leaf) return;
        const t = ease(clamp01(steps - index));
        leaf.style.transform = `rotateY(${-180 * t}deg)`;
        leaf.style.setProperty("--bend", Math.sin(Math.PI * t).toFixed(3));
        // Antes da metade a folha está na pilha da direita (a de cima é a de menor índice); depois, na da esquerda.
        leaf.style.zIndex = t > 0.5 ? String(10 + index) : String(10 + STEPS - index);
      });
      bookRef.current?.style.setProperty("--open", ease(clamp01(steps)).toFixed(3));
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [reduced]);

  const heading = (
    <div className="hb-copy">
      {/* Palavra por palavra: sobem e ganham foco em sequência quando a seção aparece. */}
      <h2 id="hobbit-book-title" className={`hb-title${shown || reduced ? " is-in" : ""}`} aria-label={HEADLINE.join(" ")}>
        {HEADLINE.map((word, index) => (
          <span key={word} className={index === HEADLINE.length - 1 ? "kw" : undefined} style={{ "--w": index }} aria-hidden="true">
            {word}{" "}
          </span>
        ))}
      </h2>
      <p className="hb-lead">
        Descubra se uma história é para você antes de levá-la para a estante. No Shelf, cada obra vem com resumo,
        nota de quem já leu e o seu progresso, página por página.
      </p>
      {onStart && (
        <div className="hb-actions">
          <Button size="lg" onClick={onStart}>{ctaLabel || "Criar minha estante"}</Button>
        </div>
      )}
    </div>
  );

  if (reduced) {
    return (
      <section className="welcome-section welcome-section--paper hb hb--static" aria-labelledby="hobbit-book-title">
        <div className="hb-static">
          {heading}
          <ol className="hb-static__pages">
            {PAGES.map((page, index) => (
              <li key={page.part} className="hb-page">
                <SummaryPage page={page} index={index} />
              </li>
            ))}
          </ol>
        </div>
      </section>
    );
  }

  // Folha i: frente = capa (i = 0) ou página i; verso = guarda (i = 0) ou abertura da parte i + 1.
  const leaves = [
    { front: <Cover />, back: <Endpaper /> },
    ...PAGES.map((page, index) => ({
      front: <SummaryPage page={page} index={index} />,
      back: PAGES[index + 1] ? <Opener page={PAGES[index + 1]} /> : null,
    })),
  ];

  return (
    <section ref={sectionRef} className="welcome-section welcome-section--paper hb" aria-labelledby="hobbit-book-title">
      <div className="hb-stage">
        {heading}
        <div className="hb-scene">
          <div ref={bookRef} className="hb-book" style={{ "--open": 0 }}>
            <div className="hb-book__block" aria-hidden="true" />
            {leaves.map((leaf, index) => (
              <div
                key={index}
                ref={(node) => {
                  leafRefs.current[index] = node;
                }}
                className={`hb-leaf${index === 0 ? " hb-leaf--cover" : ""}`}
                style={{ zIndex: 10 + STEPS - index }}
                // Leitores de tela leem as cinco páginas em ordem, sem depender do scroll; a capa é decorativa.
                aria-hidden={index === 0 || undefined}
              >
                <div className="hb-face hb-face--front">{leaf.front}</div>
                <div className="hb-face hb-face--back">{leaf.back}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
