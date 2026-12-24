import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import useAvatar from "@/features/profile/useAvatar";
import { useAuth } from "@/app/AuthContext";
import { LibraryProvider } from "@/app/LibraryContext";
import { ToastProvider } from "@/app/ToastContext";
import { ReadingSessionProvider } from "@/app/ReadingSessionContext";
import { Link, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import TextType from "@/components/TextType";
import SplitText from "@/components/SplitText";
import SessionReview from "@/features/reading/SessionReview";
import { useEffect, useState } from "react";
import { applyTheme } from "@/lib/theme";
import { useI18n } from "@/i18n/I18nContext";
import "./paper-shell.css";
import "./app-rail.css";

function AppShell() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { username, signOut, accessToken } = useAuth();
  const avatar = useAvatar(accessToken);
  const { t } = useI18n();
  const activeView = ACTIVE_VIEWS[pathname] ?? "library";

  // Tema escolhido no perfil: vale dentro do app; ao sair para a abertura, volta o claro.
  useEffect(() => {
    applyTheme();
    return () => applyTheme("light");
  }, []);

  const [collapsed, setCollapsed] = useState(readCollapsed);
  function toggleRail() {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem(RAIL_KEY, next ? "collapsed" : "open");
      } catch {
        // Sem armazenamento: vale só nesta visita.
      }
      return next;
    });
  }

  const avatarImage = (
    <Avatar className="library-header__avatar" aria-hidden="true">
      {avatar && <AvatarImage src={avatar} alt="" />}
      <AvatarFallback>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.2" /><path d="M5.5 20c.5-3.8 2.9-5.8 6.5-5.8s6 2 6.5 5.8" /></svg>
      </AvatarFallback>
    </Avatar>
  );
  const profileLabel = username ? `Perfil de ${username}` : t("nav.profile");
  const profileCurrent = activeView === "profile" ? "page" : undefined;

  return (
    <main id="library-main" className={`library-landing has-navigation has-rail${collapsed ? " is-rail-collapsed" : ""} ${PAPER_VIEWS.has(activeView) ? "library-landing--paper" : "library-landing--themed"}`}>
      <a className="skip-link" href="#library-content">{t("nav.skip")}</a>
      {/* Coluna de navegação: à esquerda no computador (pode ser recolhida), barra fixa embaixo no celular. */}
      <aside className="app-rail">
        <Link className="app-rail__brand" to="/" aria-label="Shelf">
          <span className="app-rail__brand-full" aria-hidden="true">
            <SplitText tag="span" text="Shelf." className="library-wordmark__split" effect="rise" splitType="chars" delay={45} duration={0.8} staggerFrom="start" trigger="load" textAlign="left" />
          </span>
          <span className="app-rail__brand-short" aria-hidden="true">S.</span>
        </Link>
        <nav className="app-rail__nav" aria-label={t("nav.main")}>
          {NAV_ITEMS.map((item, index) => (
            <button
              key={item.view}
              type="button"
              className={`app-rail__item${activeView === item.view ? " is-active" : ""}${item.desktopOnly ? " app-rail__item--desktop" : ""}`}
              aria-label={t(item.label)}
              title={collapsed ? t(item.label) : undefined}
              aria-current={activeView === item.view ? "page" : undefined}
              onClick={() => navigate(item.path)}
            >
              <span className="app-rail__icon" aria-hidden="true">{NAV_ICONS[item.view]}</span>
              <TextType as="span" text={t(item.label)} typingSpeed={42} initialDelay={120 + index * 150} loop={false} typeEffect="fade" cursorStyle="bar" showCursor={false} className="app-rail__label" />
              <span className="app-rail__short" aria-hidden="true">{t(item.short || item.label)}</span>
            </button>
          ))}
        </nav>
        <div className="app-rail__foot">
          <button type="button" className="app-rail__item app-rail__collapse" aria-expanded={!collapsed} aria-label={collapsed ? t("nav.expand") : t("nav.collapse")} onClick={toggleRail} title={collapsed ? t("nav.expand") : undefined}>
            <span className="app-rail__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="app-rail__chevrons"><path d="M11.5 6.5 6 12l5.5 5.5M18 6.5 12.5 12l5.5 5.5" /></svg>
            </span>
            <span className="app-rail__label">{collapsed ? t("nav.expand") : t("nav.collapse")}</span>
          </button>
          <div className="app-rail__user">
            <Link className="library-header__profile" to="/perfil" aria-label={profileLabel} aria-current={profileCurrent} title={collapsed ? profileLabel : undefined}>
              {avatarImage}
            </Link>
            <Link className="app-rail__who" to="/perfil" tabIndex={-1} aria-hidden="true">
              <strong>{username}</strong>
            </Link>
            <button type="button" className="app-rail__out" onClick={signOut} title={collapsed ? t("nav.signOut") : undefined} aria-label={t("nav.signOut")}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10v-2.2H6.2V6.2H10z" /><path d="m15.4 7.2-1.6 1.6 2.1 2.1H9v2.2h6.9l-2.1 2.1 1.6 1.6 4.8-4.8z" /></svg>
              <span>{t("nav.signOut")}</span>
            </button>
          </div>
        </div>
      </aside>
      {/* No celular o logotipo e o perfil ficam no topo; no computador estão na coluna. */}
      <header className="library-header">
        <Link className="library-wordmark" to="/">Shelf.</Link>
        <div className="library-header__actions">
          <Link className="library-header__settings" to="/configuracoes" aria-label={t("nav.settings")} aria-current={activeView === "settings" ? "page" : undefined}>{NAV_ICONS.settings}</Link>
          <Link className="library-header__profile" to="/perfil" aria-label={profileLabel} aria-current={profileCurrent}>{avatarImage}</Link>
          <button className="library-text-button" type="button" onClick={signOut}>{t("nav.signOut")}</button>
        </div>
      </header>
      <Outlet />
      <SessionReview />
    </main>
  );
}

const RAIL_KEY = "shelf.rail";
function readCollapsed() {
  try {
    return localStorage.getItem(RAIL_KEY) === "collapsed";
  } catch {
    return false;
  }
}
const NAV_ITEMS = [
  { view: "home", path: "/inicio", label: "nav.home" },
  { view: "library", path: "/biblioteca", label: "nav.library", short: "nav.libraryShort" },
  { view: "explore", path: "/catalogo", label: "nav.explore", short: "nav.exploreShort" },
  { view: "progress", path: "/progresso", label: "nav.progress" },
  { view: "notes", path: "/anotacoes", label: "nav.notes" },
  { view: "analysis", path: "/analise", label: "nav.analysis" },
  // No celular, Configurações sai da barra de baixo e vira a engrenagem do topo.
  { view: "settings", path: "/configuracoes", label: "nav.settings", short: "nav.settingsShort", desktopOnly: true },
];

// Ícones sólidos (preenchidos com a cor do texto), no mesmo traço entre si.
const NAV_ICONS = {
  // Olho: contorno amendoado com a íris vazada e a pupila cheia.
  home: <svg viewBox="0 0 24 24" fillRule="evenodd"><path d="M12 4.8c-5.6 0-9.4 4.4-10.7 7.2C2.6 14.8 6.4 19.2 12 19.2s9.4-4.4 10.7-7.2C21.4 9.2 17.6 4.8 12 4.8zm0 3a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4zm0 1.9a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6z" /></svg>,
  library: (
    <svg viewBox="0 0 24 24" fillRule="evenodd">
      <path d="M5.3 15.6H21v5.6H5.3a2.8 2.8 0 0 1 0-5.6zm2 1.3v3h12.4v-3z" />
      <path d="M7.2 10.2H22v5H7.2a2.5 2.5 0 0 1 0-5zm1.9 1.2v2.6h11.6v-2.6z" />
      <path d="M4.8 4.6H20v5.2H4.8a2.6 2.6 0 0 1 0-5.2zm2 1.2v2.8h11.9V5.8z" />
    </svg>
  ),
  explore: (
    <svg viewBox="0 0 24 24" fillRule="evenodd">
      <path d="M10.2 2.5a7.7 7.7 0 1 1 0 15.4 7.7 7.7 0 0 1 0-15.4zm0 2.6a5.1 5.1 0 1 0 0 10.2 5.1 5.1 0 0 0 0-10.2z" />
      <path d="m15.3 16.9 1.6-1.6 5.4 5.4a1.1 1.1 0 0 1-1.6 1.6z" />
    </svg>
  ),
  progress: (
    <svg viewBox="0 0 24 24" fillRule="evenodd">
      <path d="M10.5 4.5a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm0 2.3a6.7 6.7 0 1 0 0 13.4 6.7 6.7 0 0 0 0-13.4zm0 2.2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 2.2a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z" />
      <path d="m10 14 8.4-8.4.9.9-8.4 8.4z" />
      <path d="M17.4 2.6 19 4.9l2.3 1.6-2.9 1-2.6-.4-.4-2.6z" />
    </svg>
  ),
  notes: (
    <svg viewBox="0 0 24 24" fillRule="evenodd">
      <path d="M17.5 9H20v13H7.5v-2.5h10z" />
      <path d="M4 6.5h2.9v6.4h5.2V6.5h4.4v13H4zm2.2 6.8v1.1h5.6v-1.1zm0 2v1.1h8.1v-1.1zm0 2v1.1h8.1v-1.1z" />
      <path d="M9.5 2.4a1.8 1.8 0 0 1 1.8 1.8v6.2a1.8 1.8 0 0 1-3.6 0V4.2a1.8 1.8 0 0 1 1.8-1.8zm0 1.2a.6.6 0 0 0-.6.6v6.2a.6.6 0 0 0 1.2 0V4.2a.6.6 0 0 0-.6-.6z" />
    </svg>
  ),
  analysis: (
    <svg viewBox="0 0 24 24" fillRule="evenodd">
      <path d="M7 2.5h10a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2zm5 5.3-3.1 4.2 3.1 4.2 3.1-4.2zM7.3 4.8v2.1h2.1V4.8zm7.3 12.3v2.1h2.1v-2.1z" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24">
      {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => <rect key={angle} x="10.1" y="1.5" width="3.8" height="4.8" rx="1.1" transform={`rotate(${angle} 12 12)`} />)}
      <path fillRule="evenodd" d="M12 4.6a7.4 7.4 0 1 1 0 14.8 7.4 7.4 0 0 1 0-14.8zm0 4.3a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2z" />
    </svg>
  ),
};
// Telas já no tema papel; as demais ainda usam o tema escuro.
const PAPER_VIEWS = new Set(["home", "library", "explore", "progress", "notes", "profile", "settings", "analysis"]);

const ACTIVE_VIEWS = {
  "/inicio": "home",
  "/biblioteca": "library",
  "/catalogo": "explore",
  "/progresso": "progress",
  "/anotacoes": "notes",
  "/perfil": "profile",
  "/analise": "analysis",
  "/configuracoes": "settings",
};

/** Moldura das telas logadas: exige sessão e fornece a biblioteca às telas filhas. */
export default function AppLayout() {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  if (!isAuthenticated) return <Navigate to="/entrar" replace state={{ from: location }} />;
  return (
    <LibraryProvider>
      <ToastProvider>
        <ReadingSessionProvider>
          <AppShell />
        </ReadingSessionProvider>
      </ToastProvider>
    </LibraryProvider>
  );
}
