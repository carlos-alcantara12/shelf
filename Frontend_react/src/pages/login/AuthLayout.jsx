import { Link } from "react-router-dom";
import ShelfLogo from "@/components/ShelfLogo";
import { LanguageMenu, useI18n } from "@/i18n/I18nContext";
import AuthShelf from "./AuthShelf";
import "./auth.css";

/**
 * Molde de entrar e criar conta em duas colunas: à esquerda, a marca sobre uma estante que se enche
 * ao abrir a tela; à direita, o formulário. No celular fica só o formulário.
 */
export default function AuthLayout({ title, subtitle, titleId, footer, children }) {
  const { t } = useI18n();
  return (
    <main className="auth">
      <aside className="auth__aside">
        <Link to="/" className="auth__brand auth__brand--light" aria-label="Shelf">
          <ShelfLogo size={36} />
        </Link>
        <AuthShelf />
        <div className="auth__pitch">
          <p className="auth__pitch-title">{t("auth.asideTitle")}</p>
          <p className="auth__pitch-text">{t("auth.asideText")}</p>
        </div>
      </aside>

      <div className="auth__panel">
        <header className="auth__top">
          <Link to="/" className="auth__brand auth__brand--mobile" aria-label="Shelf">
            <ShelfLogo size={32} />
          </Link>
          <LanguageMenu />
        </header>
        <section className="auth__card" aria-labelledby={titleId}>
          <h1 id={titleId}>{title}</h1>
          {subtitle && <p className="auth__sub">{subtitle}</p>}
          {children}
          {footer && <div className="auth__footer">{footer}</div>}
        </section>
        <p className="auth__legal">{t("auth.legal")}</p>
      </div>
    </main>
  );
}
