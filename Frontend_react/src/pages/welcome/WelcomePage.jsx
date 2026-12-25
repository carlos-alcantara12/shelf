import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import AnimatedContent from "@/components/AnimatedContent";
import SpiralBookCanvas from "@/components/SpiralBookCanvas";
import TextType from "@/components/TextType";
import { welcomeBookCovers } from "@/data/welcomeBookCovers";
import { Button } from "@/design-system";
import ShelfLogo from "@/components/ShelfLogo";
import { LanguageMenu, useI18n } from "@/i18n/I18nContext";
import FeatureCarousel from "./FeatureCarousel";
import HobbitBook from "./HobbitBook";
import { featureSlides } from "./featureSlides";
import EvolutionShowcase from "./EvolutionShowcase";
import ProfileTeaser from "./ProfileTeaser";
import ReaderCardShowcase from "./ReaderCardShowcase";
import BookMarquee from "./BookMarquee";
import "./welcome.css";

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function WelcomeScreen({ onNavigate, isAuthenticated }) {
  const { t } = useI18n();
  const [isLeaving, setIsLeaving] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const screenRef = useRef(null);
  const profileRef = useRef(null);
  const continueTimerRef = useRef(null);

  useEffect(() => () => window.clearTimeout(continueTimerRef.current), []);

  useEffect(() => {
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (!themeColor) return undefined;
    const previousColor = themeColor.content;
    themeColor.content = "#efe7dc";
    return () => {
      themeColor.content = previousColor;
    };
  }, []);

  // O cabeçalho ganha fundo quando a página sai do topo.
  useEffect(() => {
    const update = () => setIsScrolled(window.scrollY > 24);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  // Quem já tem sessão vai direto à biblioteca; os demais escolhem entre entrar e criar conta (diagnóstico).
  function go(destination) {
    if (isLeaving) return;
    setIsLeaving(true);
    continueTimerRef.current = window.setTimeout(() => onNavigate(destination), prefersReducedMotion() ? 0 : 260);
  }
  const loginPath = isAuthenticated ? "/biblioteca" : "/entrar";
  // Quem cria a conta passa antes pela apresentação: os problemas de ler sem conhecer o próprio perfil e o teste.
  const signupPath = isAuthenticated ? "/biblioteca" : "/comecar";

  // Luz que acompanha o ponteiro no fundo.
  useEffect(() => {
    const screen = screenRef.current;
    const supportsPointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    if (!screen || !supportsPointer.matches || prefersReducedMotion()) return undefined;

    function handlePointerMove(event) {
      const x = Math.max(0, Math.min(1, event.clientX / window.innerWidth));
      const y = Math.max(0, Math.min(1, event.clientY / window.innerHeight));
      screen.style.setProperty("--pointer-x", `${(x * 100).toFixed(1)}%`);
      screen.style.setProperty("--pointer-y", `${(y * 100).toFixed(1)}%`);
      screen.style.setProperty("--depth-shift-x", `${((0.5 - x) * 10).toFixed(1)}px`);
      screen.style.setProperty("--depth-shift-y", `${((0.5 - y) * 8).toFixed(1)}px`);
    }
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    return () => window.removeEventListener("pointermove", handlePointerMove);
  }, []);

  // Quem já tem conta vê um único atalho para a estante (no cabeçalho); os convites de criar conta somem.
  const ctaLabel = t("welcome.cta");
  const startSignup = isAuthenticated ? null : () => go(signupPath);

  return (
    <main
      ref={screenRef}
      className={`welcome-screen${isScrolled ? " is-scrolled" : ""}${isLeaving ? " is-leaving" : ""}`}
      aria-label={t("welcome.aria")}
    >
      <header className="welcome-header">
        <a className="welcome-logo" href="#top" aria-label="Shelf" onClick={(event) => { event.preventDefault(); window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" }); }}>
          <ShelfLogo size={40} />
        </a>
        <div className="welcome-header__actions">
          <LanguageMenu />
          {isAuthenticated ? (
            <Button size="sm" onClick={() => go(loginPath)}>
              {t("header.myShelf")}
            </Button>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={() => go(loginPath)}>
                {t("header.login")}
              </Button>
              <Button size="sm" onClick={() => go(signupPath)}>
                {t("header.signup")}
              </Button>
            </>
          )}
        </div>
      </header>

      <div className="welcome-grain" aria-hidden="true" />
      <div className="welcome-depth" aria-hidden="true" />
      <div className="welcome-book-drift" aria-hidden="true">
        <SpiralBookCanvas items={welcomeBookCovers} />
      </div>

      <section className="welcome-content" aria-label={t("welcome.region")}>
        <div className="welcome-hero">
          <div className="brand-lockup" aria-label="Shelf">
            <h1 className="brand-name" aria-label="Shelf">
              <TextType
                as="span"
                text="Shelf"
                typingSpeed={135}
                initialDelay={450}
                loop={false}
                showCursor
                cursorStyle="bar"
                cursorGlide
                cursorColor="#c9a27e"
                typeEffect="fade"
                className="brand-name__typed"
              />
            </h1>
          </div>
          <AnimatedContent trigger="mount" distance={16} duration={0.8} delay={1.1}>
            <p className="welcome-hero__tagline">{t("welcome.taglineA")} <span className="kw">{t("welcome.taglineKw")}</span></p>
            <p className="welcome-hero__sub">{t("welcome.sub")}</p>
            {startSignup && (
              <Button size="lg" onClick={startSignup}>
                {ctaLabel}
              </Button>
            )}
          </AnimatedContent>
        </div>
        <button
          className="welcome-scroll-button"
          type="button"
          aria-label={t("welcome.scroll")}
          onClick={() =>
            document
              .getElementById("welcome-features")
              ?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth" })
          }
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M12 4v15m-6-6 6 6 6-6" />
          </svg>
        </button>
      </section>

      <section
        id="welcome-features"
        className="welcome-section welcome-section--paper welcome-intro"
        aria-label="Apresentação"
      >
        <AnimatedContent distance={40} duration={0.8}>
          <section className="welcome-feature-showcase" aria-labelledby="welcome-feature-title">
            <h2 id="welcome-feature-title">{t("welcome.featuresA")} <span className="kw">Shelf</span></h2>
            <FeatureCarousel slides={featureSlides} label={t("welcome.features")} />
          </section>
        </AnimatedContent>
      </section>

      <HobbitBook />

      {/* O perfil é aberto a todos: quem já tem conta também faz o questionário e salva o resultado. */}
      <ProfileTeaser sectionRef={profileRef} onStart={() => go(isAuthenticated ? "/diagnostico" : "/comecar")} />

      <EvolutionShowcase />

      <BookMarquee />

      <ReaderCardShowcase />
    </main>
  );
}

export default function WelcomePage() {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  return (
    <WelcomeScreen
      isAuthenticated={isAuthenticated}
      onNavigate={navigate}
    />
  );
}
