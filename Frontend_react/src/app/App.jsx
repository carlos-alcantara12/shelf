import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigationType } from "react-router-dom";
import { AuthProvider } from "./AuthContext";
import { I18nProvider, useI18n } from "@/i18n/I18nContext";

// Cada página é carregada só quando a pessoa chega nela.
const AppLayout = lazy(() => import("./AppLayout"));
const WelcomePage = lazy(() => import("@/pages/welcome/WelcomePage"));
const LoginPage = lazy(() => import("@/pages/login/LoginPage"));
const HomePage = lazy(() => import("@/pages/home/HomePage"));
const LibraryPage = lazy(() => import("@/pages/library/LibraryPage"));
const CatalogPage = lazy(() => import("@/pages/catalog/CatalogPage"));
const ProgressPage = lazy(() => import("@/pages/progress/ProgressPage"));
const NotesPage = lazy(() => import("@/pages/notes/NotesPage"));
const ProfilePage = lazy(() => import("@/pages/profile/ProfilePage"));
const SettingsPage = lazy(() => import("@/pages/settings/SettingsPage"));
const AnalysisPage = lazy(() => import("@/pages/analysis/AnalysisPage"));
const SignUpPage = lazy(() => import("@/pages/signup/SignUpPage"));
const DiagnosticIntroPage = lazy(() => import("@/pages/diagnostic/IntroPage"));
const DiagnosticLevelPage = lazy(() => import("@/pages/diagnostic/LevelPage"));
const DiagnosticQuestionsPage = lazy(() => import("@/pages/diagnostic/QuestionsPage"));
const DiagnosticResultPage = lazy(() => import("@/pages/diagnostic/ResultPage"));
const DiagnosticReviewPage = lazy(() => import("@/pages/diagnostic/ReviewPage"));

const PAGE_TITLES = {
  "/": "Shelf — sua biblioteca",
  "/entrar": "Entrar · Shelf",
  "/cadastro": "Criar conta · Shelf",
  "/comecar": "Antes do teste · Shelf",
  "/diagnostico": "Perfil de leitor · Shelf",
  "/diagnostico/perguntas": "Perguntas · Perfil de leitor · Shelf",
  "/diagnostico/resultado": "Resultado · Perfil de leitor · Shelf",
  "/diagnostico/revisar": "Revisar respostas · Shelf",
  "/inicio": "Visualizar · Shelf",
  "/biblioteca": "Minha biblioteca · Shelf",
  "/catalogo": "Explorar obras · Shelf",
  "/progresso": "Progresso · Shelf",
  "/anotacoes": "Anotações · Shelf",
  "/perfil": "Meu perfil · Shelf",
  "/configuracoes": "Configurações · Shelf",
  "/analise": "Análise · Shelf",
};

/** Dá a cada tela o seu título de aba (histórico do navegador e leitores de tela). */
function PageTitle() {
  const { pathname } = useLocation();
  const { t, lang } = useI18n();
  useEffect(() => {
    const key = `title.${pathname}`;
    const translated = t(key);
    document.title = translated !== key ? translated : PAGE_TITLES[pathname] || t("title./");
  }, [pathname, t, lang]);
  return null;
}

/**
 * Página nova começa do topo. Sem isto, quem rolava o Início até embaixo e clicava em Progresso caía no meio
 * da página nova (e salvar o teste abria a Análise rolada até o fim). Voltar/avançar (POP) e links para uma
 * seção (#âncora) ficam com o navegador.
 */
function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const navigationType = useNavigationType();
  useEffect(() => {
    if (navigationType === "POP" || hash) return;
    window.scrollTo(0, 0);
  }, [pathname, hash, navigationType]);
  return null;
}

export default function App() {
  return (
    <I18nProvider>
    <BrowserRouter>
      <PageTitle />
      <ScrollToTop />
      <AuthProvider>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<WelcomePage />} />
            <Route path="/entrar" element={<LoginPage />} />
            <Route path="/cadastro" element={<SignUpPage />} />
            <Route path="/comecar" element={<DiagnosticIntroPage />} />
            <Route path="/diagnostico" element={<DiagnosticLevelPage />} />
            <Route path="/diagnostico/perguntas" element={<DiagnosticQuestionsPage />} />
            <Route path="/diagnostico/resultado" element={<DiagnosticResultPage />} />
            <Route path="/diagnostico/revisar" element={<DiagnosticReviewPage />} />
            <Route element={<AppLayout />}>
              <Route path="/inicio" element={<HomePage />} />
            <Route path="/biblioteca" element={<LibraryPage />} />
              <Route path="/catalogo" element={<CatalogPage />} />
              <Route path="/progresso" element={<ProgressPage />} />
              <Route path="/anotacoes" element={<NotesPage />} />
              <Route path="/perfil" element={<ProfilePage />} />
              <Route path="/analise" element={<AnalysisPage />} />
              <Route path="/configuracoes" element={<SettingsPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
    </I18nProvider>
  );
}
