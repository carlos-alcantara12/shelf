import { Link } from "react-router-dom";
import ShelfLogo from "@/components/ShelfLogo";
import SpiralBookCanvas from "@/components/SpiralBookCanvas";
import { welcomeBookCovers } from "@/data/welcomeBookCovers";
import { LanguageMenu, useI18n } from "@/i18n/I18nContext";
import "./auth.css";

/**
 * Molde de entrar e criar conta, no estilo enxuto: marca e idioma no topo, um cartão central com
 * título, subtítulo, formulário e, no pé, o caminho para a outra tela.
 */
export default function AuthLayout({ title, subtitle, titleId, footer, children }) {
  const { t } = useI18n();
  return (
    <main className="auth">
      <div className="auth__backdrop" aria-hidden="true">
        <SpiralBookCanvas items={welcomeBookCovers} />
      </div>
      <header className="auth__top">
        <Link to="/" className="auth__brand" aria-label="Shelf">
          <ShelfLogo size={36} />
        </Link>
        <LanguageMenu />
      </header>
      <section className="auth__card" aria-labelledby={titleId}>
        <ShelfLogo size={48} showName={false} className="auth__mark" />
        <h1 id={titleId}>{title}</h1>
        {subtitle && <p className="auth__sub">{subtitle}</p>}
        {children}
        {footer && <div className="auth__footer">{footer}</div>}
      </section>
      <p className="auth__legal">{t("auth.legal")}</p>
    </main>
  );
}
