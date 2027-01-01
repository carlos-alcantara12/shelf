import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import { getSoundEnabled, playSound, setSoundEnabled } from "@/lib/sounds";
import { getThemePreference, setThemePreference } from "@/lib/theme";
import "./settings.css";

const THEMES = [
  { value: "light", label: "Claro", note: "Papel creme, tinta escura." },
  { value: "dark", label: "Escuro", note: "Café no fundo, menos brilho à noite." },
  { value: "system", label: "Do aparelho", note: "Acompanha o tema do sistema." },
];

// Atalhos para onde cada ajuste da leitura já mora (a meta fica no relatório, o teste na análise).
const READING_LINKS = [
  { to: "/progresso", tone: "moss", icon: "target", title: "Meta de leitura", note: "Minutos ou páginas por dia, no relatório." },
  { to: "/analise", tone: "plum", icon: "spark", title: "Perfil de leitor", note: "Refaça o teste e veja os livros indicados." },
  { to: "/anotacoes", tone: "saffron", icon: "note", title: "Anotações", note: "Ideias, citações e versos guardados." },
];

const ICONS = {
  palette: <><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.6-1-2.6 0-.9.7-1.6 1.6-1.6h2.2a3.9 3.9 0 0 0 3.9-3.9c0-4-3.8-7.2-8.5-7.2z" /><circle cx="7.8" cy="11" r="1.1" /><circle cx="10.5" cy="7.4" r="1.1" /><circle cx="15" cy="7.6" r="1.1" /></>,
  book: <><path d="M4.5 5.5c2.5-1 5-1 7.5.8v13c-2.5-1.8-5-1.8-7.5-.8z" /><path d="M19.5 5.5c-2.5-1-5-1-7.5.8v13c2.5-1.8 5-1.8 7.5-.8z" /></>,
  user: <><circle cx="12" cy="8.5" r="3.8" /><path d="M4.8 20c.9-3.6 3.7-5.6 7.2-5.6s6.3 2 7.2 5.6" /></>,
  target: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="0.8" /></>,
  spark: <path d="M12 3.5l1.9 5.2 5.6.3-4.4 3.5 1.5 5.4L12 14.8l-4.6 3.1 1.5-5.4-4.4-3.5 5.6-.3z" />,
  note: <><path d="M5 4.5h9l5 5V19.5H5z" /><path d="M14 4.5v5h5M8.5 13h7M8.5 16h5" /></>,
  arrow: <path d="M9 6l6 6-6 6" />,
  bell: <><path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2h-14z" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" /></>,
  play: <path d="M9 7.5v9l7-4.5z" />,
  out: <><path d="M14 4.5h4.5v15H14" /><path d="M10 8l-4 4 4 4M6 12h9" /></>,
};

function Icon({ name }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>;
}

/** Cabeçalho de seção: selo do assunto, título e uma linha de explicação. */
function BoxHead({ id, icon, tone, title, note }) {
  return (
    <div className="st-box__head">
      <span className={`st-badge st-badge--${tone}`}><Icon name={icon} /></span>
      <div>
        <h2 id={id}>{title}</h2>
        <p>{note}</p>
      </div>
    </div>
  );
}

// Sons que a pessoa pode ouvir antes de decidir (os mesmos das notificações).
const SOUND_SAMPLES = [
  { kind: "celebrate", label: "Meta batida" },
  { kind: "success", label: "Confirmação" },
];

/** Configurações do app: aparência, sons das notificações, atalhos da leitura e a conta. */
export default function SettingsPage() {
  const { username, signOut } = useAuth();
  const [theme, setTheme] = useState(getThemePreference);
  const [sound, setSound] = useState(getSoundEnabled);

  function toggleSound() {
    const next = !sound;
    setSound(next);
    setSoundEnabled(next);
    if (next) playSound("success");
  }

  function choose(value) {
    setTheme(value);
    setThemePreference(value);
  }

  return (
    <section id="library-content" className="st" aria-labelledby="settings-title">
      <header className="st-header">
        <p className="st-eyebrow">Do seu jeito</p>
        <h1 id="settings-title">Configurações</h1>
      </header>

      <section className="st-box" aria-labelledby="st-look-title">
        <BoxHead id="st-look-title" icon="palette" tone="plum" title="Aparência" note="Vale para este navegador." />
        <div className="st-themes" role="radiogroup" aria-labelledby="st-look-title">
          {THEMES.map((item) => (
            <button
              key={item.value}
              type="button"
              role="radio"
              aria-checked={theme === item.value}
              className={`st-theme${theme === item.value ? " is-active" : ""}`}
              onClick={() => choose(item.value)}
            >
              <span className={`st-theme__preview st-theme__preview--${item.value}`} aria-hidden="true">
                <span className="st-theme__rail" />
                <span className="st-theme__lines"><i /><i /><i /><b /></span>
              </span>
              <span className="st-theme__text">
                <strong>{item.label}</strong>
                <small>{item.note}</small>
              </span>
              <span className="st-theme__check" aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>

      <section className="st-box" aria-labelledby="st-notify-title">
        <BoxHead id="st-notify-title" icon="bell" tone="saffron" title="Notificações" note="Vale para este navegador." />
        <div className="st-sound">
          <span className="st-sound__text">
            <strong id="st-sound-label">Sons de notificação</strong>
            <small>Um sino quando você bate a meta e um toque curto nas confirmações.</small>
          </span>
          <button type="button" role="switch" aria-checked={sound} aria-labelledby="st-sound-label" className="st-switch" onClick={toggleSound}>
            <span className="st-switch__knob" aria-hidden="true" />
          </button>
        </div>
        <div className="st-samples" role="group" aria-label="Ouvir os sons">
          {SOUND_SAMPLES.map((item) => (
            <button key={item.kind} type="button" className="st-sample" onClick={() => playSound(item.kind, { force: true })}>
              <Icon name="play" />
              Ouvir: {item.label}
            </button>
          ))}
        </div>
      </section>

      <section className="st-box" aria-labelledby="st-reading-title">
        <BoxHead id="st-reading-title" icon="book" tone="moss" title="Sua leitura" note="Onde ajustar o que guia o seu dia." />
        <ul className="st-links">
          {READING_LINKS.map((item) => (
            <li key={item.to}>
              <Link className={`st-link st-link--${item.tone}`} to={item.to}>
                <span className={`st-badge st-badge--${item.tone}`}><Icon name={item.icon} /></span>
                <span className="st-link__text">
                  <strong>{item.title}</strong>
                  <small>{item.note}</small>
                </span>
                <span className="st-link__arrow"><Icon name="arrow" /></span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="st-box" aria-labelledby="st-account-title">
        <BoxHead id="st-account-title" icon="user" tone="terracotta" title="Conta" note="Conectado neste navegador." />
        <div className="st-account">
          <span className="st-account__avatar" aria-hidden="true">{(username || "?").slice(0, 1).toUpperCase()}</span>
          <span className="st-account__name">
            <strong>{username}</strong>
            <Link to="/perfil">Ver meu perfil</Link>
          </span>
          <button type="button" className="st-out" onClick={signOut}>
            <Icon name="out" />
            Sair
          </button>
        </div>
      </section>
    </section>
  );
}
