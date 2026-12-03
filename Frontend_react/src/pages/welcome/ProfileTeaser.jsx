import { useEffect, useRef, useState } from "react";
import AnimatedContent from "@/components/AnimatedContent";
import { Button, Container, Heading, Section } from "@/design-system";

const STEPS = [
  { title: "Responda", text: "Perguntas simples sobre o que você gosta de ler." },
  { title: "Descubra", text: "Seu tipo de leitor, gêneros e jeito de ler." },
  { title: "Salve", text: "Crie a conta quando quiser e o perfil fica guardado nela." },
];



/** Marca quando o elemento entra na tela (uma vez), para disparar as animações de entrada. */
function useInView(threshold = 0.2) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { threshold },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [threshold]);
  return [ref, seen];
}

// Eixos de estilo do questionário real (Backend/diagnostic/axes.py): 0 = primeiro polo, 100 = segundo.
const AXES = [
  { code: "S1", name: "Ritmo", low: "Contemplativo", high: "Acelerado", color: "S1" },
  { code: "S2", name: "Foco", low: "Personagens", high: "Trama", color: "S2" },
  { code: "S3", name: "Tom", low: "Leve", high: "Sombrio", color: "S3" },
  { code: "S5", name: "Realidade", low: "Realista", high: "Imaginativo", color: "S5" },
];

// Tipos de leitor alcançáveis com esses eixos, com os mesmos centros e pesos do backend
// ({ eixo: [alvo, peso] }). O resultado é o centro mais próximo, como em scoring._rank_archetypes.
const ARCHETYPES = [
  {
    label: "Contemplativo",
    summary: "Lê devagar, saboreia a escrita e prefere o íntimo ao espetáculo.",
    centroid: { S1: [20, 3], S2: [25, 2], S3: [45, 1] },
    genres: ["Clássicos", "Poesia", "Romance"],
  },
  {
    label: "Maratonista",
    summary: "Devora livros e séries; precisa de ritmo e reviravoltas.",
    centroid: { S1: [85, 3], S2: [80, 2], S3: [65, 1] },
    genres: ["Mistério", "Suspense", "Fantasia"],
  },
  {
    label: "Sentimental",
    summary: "Lê para sentir; as personagens importam mais que a trama.",
    centroid: { S2: [20, 2], S1: [40, 1] },
    genres: ["Romance", "Drama", "Poesia"],
  },
  {
    label: "Imersivo",
    summary: "Gosta de mundos grandes e longos, onde mora por semanas.",
    centroid: { S2: [30, 1], S5: [85, 2] },
    genres: ["Fantasia", "Ficção científica", "Aventura"],
  },
];

const INITIAL = { S1: 74, S2: 62, S3: 58, S5: 81 };

/** Tipo mais próximo dos valores atuais e a compatibilidade (0 a 100). */
function diagnose(values) {
  return ARCHETYPES.map((archetype) => {
    const entries = Object.entries(archetype.centroid);
    const weights = entries.reduce((sum, [, [, weight]]) => sum + weight, 0);
    const distance = entries.reduce((sum, [axis, [target, weight]]) => sum + weight * Math.abs(values[axis] - target), 0) / weights;
    return { ...archetype, match: Math.round(100 - distance) };
  }).sort((a, b) => b.match - a.match)[0];
}

/** Gêneros do tipo, ajustados pelo tom: muito sombrio puxa terror; muito leve, humor. */
function genresFor(archetype, values) {
  const genres = [...archetype.genres];
  if (values.S3 >= 70 && !genres.includes("Terror")) genres[genres.length - 1] = "Terror";
  else if (values.S3 <= 30 && !genres.includes("Humor")) genres[genres.length - 1] = "Humor";
  return genres;
}

/**
 * Prévia interativa do resultado: a pessoa arrasta cada eixo e o tipo de leitor é recalculado na hora.
 * Cada barra é um <input type="range"> nativo (arrastar, tocar e setas do teclado) sob o desenho da barra.
 */
function ProfilePlayground() {
  const [values, setValues] = useState(INITIAL);
  const result = diagnose(values);
  const genres = genresFor(result, values);

  return (
    <div className="wp-deck is-live">
      <p className="wp-deck__hint">Arraste os eixos e veja o perfil mudar</p>
      <div className="wp-deck__stack">
        {/* Cartões de trás só dão profundidade ao baralho. */}
        <div className="wp-card" data-pos="2" aria-hidden="true" />
        <div className="wp-card" data-pos="1" aria-hidden="true" />
        <article className="wp-card" data-pos="0" aria-label="Simulação de resultado do perfil de leitor">
          <span className="wp-card__pill">Seu perfil seria:</span>
          <div aria-live="polite" aria-atomic="true">
            <p className="wp-card__name" key={result.label}>{result.label}</p>
            <p className="wp-card__line" key={`${result.label}-line`}>{result.summary}</p>
            <p className="wp-card__match">{result.match}% compatível</p>
          </div>
          <ul className="wp-axes">
            {AXES.map((axis, axisIndex) => {
              const score = values[axis.code];
              const lean = score >= 56 ? "high" : score <= 44 ? "low" : "mid";
              const label = lean === "mid" ? "Equilibrado" : `${lean === "high" ? score : 100 - score}% ${lean === "high" ? axis.high : axis.low}`;
              return (
                <li key={axis.code} style={{ "--axis": `var(--axis-${axis.color})`, "--i": axisIndex }}>
                  <div className="wp-axes__head">
                    <strong id={`wp-axis-${axis.code}`}>{axis.name}</strong>
                    <span>{label}</span>
                  </div>
                  <div className="wp-axes__control">
                    <i className="wp-axes__track" aria-hidden="true">
                      <b style={{ left: `${Math.min(score, 50)}%`, width: `${Math.abs(score - 50)}%` }} />
                      <em style={{ left: `${score}%` }} />
                    </i>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={score}
                      aria-labelledby={`wp-axis-${axis.code}`}
                      aria-valuetext={label}
                      onChange={(event) => setValues((current) => ({ ...current, [axis.code]: Number(event.target.value) }))}
                    />
                  </div>
                  <div className="wp-axes__poles">
                    <span className={lean === "low" ? "is-active" : ""}>{axis.low}</span>
                    <span className={lean === "high" ? "is-active" : ""}>{axis.high}</span>
                  </div>
                </li>
              );
            })}
          </ul>
          <ul className="wp-card__genres" aria-label="Gêneros em destaque">
            {genres.map((genre, genreIndex) => (
              <li key={genre} style={{ "--g": genreIndex }}>{genre}</li>
            ))}
          </ul>
        </article>
      </div>
    </div>
  );
}

export default function ProfileTeaser({ onStart, sectionRef }) {
  const [panelRef, seen] = useInView(0.25);
  return (
    <Section ref={sectionRef} className="welcome-section welcome-profile" aria-labelledby="welcome-profile-title">
      <Container size="wide">
        <div className={`wp-panel${seen ? " is-seen" : ""}`} ref={panelRef}>
          <AnimatedContent className="wp-copy" distance={32} duration={0.8}>
            <Heading level={2} id="welcome-profile-title">
              Que tipo de <span>leitor</span> você é?
            </Heading>
            <p className="wp-lead">
              Responda a umas perguntas rápidas e veja seu tipo de leitor, os gêneros que mais combinam com você e o
              que você prefere evitar. Quanto mais você responde, mais preciso fica.
            </p>
            <ol className="wp-steps">
              {STEPS.map((step, index) => (
                <li key={step.title} style={{ "--s": index }}>
                  <span aria-hidden="true">{index + 1}</span>
                  <div>
                    <strong>{step.title}</strong>
                    <p>{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="wp-cta">
              <Button size="lg" onClick={onStart}>Descobrir meu perfil</Button>
            </div>
          </AnimatedContent>
          <AnimatedContent distance={40} duration={0.9}>
            <ProfilePlayground />
          </AnimatedContent>
        </div>
      </Container>
    </Section>
  );
}
