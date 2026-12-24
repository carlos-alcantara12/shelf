import { useState } from "react";
import { getThemePreference, setThemePreference } from "@/lib/theme";
import "./settings.css";

const THEMES = [
  { value: "light", label: "Claro", note: "Papel creme, tinta escura." },
  { value: "dark", label: "Escuro", note: "Fundo escuro, menos brilho à noite." },
  { value: "system", label: "Do aparelho", note: "Acompanha o tema do sistema." },
];

/** Configurações do app. Por enquanto, a aparência (tema claro, escuro ou o do aparelho). */
export default function SettingsPage() {
  const [theme, setTheme] = useState(getThemePreference);

  function choose(value) {
    setTheme(value);
    setThemePreference(value);
  }

  return (
    <section id="library-content" className="st" aria-labelledby="settings-title">
      <h1 id="settings-title">Configurações</h1>

      <section className="st-box" aria-labelledby="st-look-title">
        <div className="st-box__head">
          <h2 id="st-look-title">Aparência</h2>
          <p>Vale para este navegador.</p>
        </div>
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
                <span className="st-theme__lines"><i /><i /><i /></span>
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
    </section>
  );
}
