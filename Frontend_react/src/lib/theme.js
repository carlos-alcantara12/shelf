// Preferência de tema: "light", "dark" ou "system" (segue o aparelho). Fica só neste navegador.
const KEY = "shelf.theme";
const media = typeof window === "undefined" ? null : window.matchMedia("(prefers-color-scheme: dark)");

export function getThemePreference() {
  try {
    const value = localStorage.getItem(KEY);
    return value === "dark" || value === "system" ? value : "light";
  } catch {
    return "light";
  }
}

function resolve(preference) {
  return preference === "system" ? (media?.matches ? "dark" : "light") : preference;
}

export function applyTheme(preference = getThemePreference()) {
  const theme = resolve(preference);
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#0d0e13" : "#f5efe6");
}

export function setThemePreference(preference) {
  try {
    localStorage.setItem(KEY, preference);
  } catch {
    // Sem armazenamento (modo privado restrito): vale só nesta visita.
  }
  applyTheme(preference);
}

// Com "system", acompanha a troca de tema do aparelho sem recarregar.
media?.addEventListener?.("change", () => {
  if (getThemePreference() === "system") applyTheme("system");
});
