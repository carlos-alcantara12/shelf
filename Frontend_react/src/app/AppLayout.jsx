import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import useAvatar from "@/features/profile/useAvatar";
import { useAuth } from "@/app/AuthContext";
import { useLibrary, LibraryProvider } from "@/app/LibraryContext";
import { ToastProvider } from "@/app/ToastContext";
import { ReadingSessionProvider } from "@/app/ReadingSessionContext";
import { Link, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import TextType from "@/components/TextType";
import SplitText from "@/components/SplitText";
import BookDetailDialog from "@/features/library/BookDetailDialog";
import { useEffect } from "react";
import { applyTheme } from "@/lib/theme";
import { LanguageMenu, useI18n } from "@/i18n/I18nContext";
import "./paper-shell.css";

function AppShell() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { username, signOut, accessToken } = useAuth();
  const avatar = useAvatar(accessToken);
  const { openedEntry, isClosingBook, closeBook, updateEntry, removeEntry } = useLibrary();
  const { t } = useI18n();
  const activeView = ACTIVE_VIEWS[pathname] ?? "library";

  // Tema escolhido no perfil: vale dentro do app; ao sair para a abertura, volta o claro.
  useEffect(() => {
    applyTheme();
    return () => applyTheme("light");
  }, []);

  return (
    <main id="library-main" className={`library-landing has-navigation ${PAPER_VIEWS.has(activeView) ? "library-landing--paper" : "library-landing--themed"}`}>
      <a className="skip-link" href="#library-content">{t("nav.skip")}</a>
    <header className="library-header">
      <button className="library-header__mark" type="button" onClick={() => navigate("/biblioteca")} aria-label="Ir para minha biblioteca">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5.5c2.6-.8 5-.3 7.5 1.2v12c-2.5-1.5-4.9-2-7.5-1.2zM19.5 5.5c-2.6-.8-5-.3-7.5 1.2v12c2.5-1.5 4.9-2 7.5-1.2z" /><path d="M12 6.7v12" /></svg>
      </button>
      <Link className="library-wordmark" to="/">
        <SplitText tag="span" text="Shelf." className="library-wordmark__split" effect="rise" splitType="chars" delay={45} duration={0.8} staggerFrom="start" trigger="load" textAlign="left" />
      </Link>
      <nav className="library-navigation" aria-label={t("nav.main")} style={{ "--active-module-index": { library: 0, explore: 1, progress: 2, notes: 3 }[activeView] ?? 0 }}>
        <span className="library-navigation__indicator" aria-hidden="true" />
        <button aria-label={t("nav.library")} aria-current={activeView === "library" ? "page" : undefined} className={activeView === "library" ? "is-active" : ""} type="button" onClick={() => navigate("/biblioteca")}><span aria-hidden="true" className="library-navigation__icon"><svg viewBox="0 0 24 24"><path d="M4.5 5.5c2.6-.8 5-.3 7.5 1.2v12c-2.5-1.5-4.9-2-7.5-1.2zM19.5 5.5c-2.6-.8-5-.3-7.5 1.2v12c2.5-1.5 4.9-2-7.5-1.2z" /><path d="M12 6.7v12" /></svg></span><TextType as="span" text={t("nav.library")} typingSpeed={42} initialDelay={240} loop={false} typeEffect="fade" cursorStyle="bar" showCursor={false} className="library-navigation__text--long" /><TextType as="span" text={t("nav.libraryShort")} typingSpeed={42} initialDelay={240} loop={false} typeEffect="fade" cursorStyle="bar" showCursor={false} className="library-navigation__text--short" aria-hidden="true" /></button>
        <button aria-label={t("nav.explore")} aria-current={activeView === "explore" ? "page" : undefined} className={activeView === "explore" ? "is-active" : ""} type="button" onClick={() => navigate("/catalogo")}><span aria-hidden="true" className="library-navigation__icon"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="m14.8 9.2-2 4.1-3.6 1.5 1.7-3.8z" /></svg></span><TextType as="span" text={t("nav.explore")} typingSpeed={42} initialDelay={430} loop={false} typeEffect="fade" cursorStyle="bar" showCursor={false} className="library-navigation__text--long" /><TextType as="span" text={t("nav.exploreShort")} typingSpeed={42} initialDelay={430} loop={false} typeEffect="fade" cursorStyle="bar" showCursor={false} className="library-navigation__text--short" aria-hidden="true" /></button>
        <button aria-label={t("nav.progress")} aria-current={activeView === "progress" ? "page" : undefined} className={activeView === "progress" ? "is-active" : ""} type="button" onClick={() => navigate("/progresso")}><span aria-hidden="true" className="library-navigation__icon"><svg viewBox="0 0 24 24"><path d="M4 19h3V11H4zM10.5 19h3V7h-3zM17 19h3V4h-3z" /></svg></span><TextType as="span" text={t("nav.progress")} typingSpeed={42} initialDelay={620} loop={false} typeEffect="fade" cursorStyle="bar" showCursor={false} /></button>
        <button aria-label={t("nav.notes")} aria-current={activeView === "notes" ? "page" : undefined} className={activeView === "notes" ? "is-active" : ""} type="button" onClick={() => navigate("/anotacoes")}><span aria-hidden="true" className="library-navigation__icon"><svg viewBox="0 0 24 24"><path d="M6 3.5h9l3 3v14H6z" /><path d="M9 10h6M9 13.5h6M9 17h3.5" /></svg></span><TextType as="span" text={t("nav.notes")} typingSpeed={42} initialDelay={800} loop={false} typeEffect="fade" cursorStyle="bar" showCursor={false} /></button>
      </nav>
      <div className="library-header__actions">
        <LanguageMenu className="library-header__lang" />
        <>
          <Link className="library-header__profile" to="/perfil" aria-label={username ? `Perfil de ${username}` : t("nav.profile")} aria-current={activeView === "profile" ? "page" : undefined}>
            <Avatar className="library-header__avatar" aria-hidden="true">
              {avatar && <AvatarImage src={avatar} alt="" />}
              <AvatarFallback>
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.2" /><path d="M5.5 20c.5-3.8 2.9-5.8 6.5-5.8s6 2 6.5 5.8" /></svg>
              </AvatarFallback>
            </Avatar>
          </Link>
        </>
        <button className="library-text-button" type="button" onClick={signOut}>{t("nav.signOut")}</button>
      </div>
    </header>
      <Outlet />
      {openedEntry && (
        <BookDetailDialog
          key={openedEntry.id}
          entry={openedEntry}
          isClosing={isClosingBook}
          onClose={closeBook}
          onEntryRemoved={removeEntry}
          onEntryUpdated={updateEntry}
        />
      )}
      <button className="back-to-welcome" type="button" onClick={() => navigate("/")}>{t("nav.backHome")}</button>
    </main>
  );
}

// Telas já no tema papel; as demais ainda usam o tema escuro.
const PAPER_VIEWS = new Set(["library", "explore", "progress", "notes", "profile"]);

const ACTIVE_VIEWS = {
  "/biblioteca": "library",
  "/catalogo": "explore",
  "/progresso": "progress",
  "/anotacoes": "notes",
  "/perfil": "profile",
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
