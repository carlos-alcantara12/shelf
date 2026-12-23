import { useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n/I18nContext";
import { answeredCount, clearDraft, loadDraft, saveProfile } from "@/lib/diagnostic";
import AuthLayout from "../login/AuthLayout";

/**
 * Último passo do fluxo de "Criar conta": cria a conta e, se a pessoa respondeu o
 * diagnóstico, envia o perfil ao servidor. Quem pulou o diagnóstico cria a conta direto.
 */
export default function SignUpPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { isAuthenticated, signIn } = useAuth();
  const alreadySignedIn = useRef(isAuthenticated);
  const [draft] = useState(loadDraft);
  const hasProfile = answeredCount(draft) > 0;
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [profileError, setProfileError] = useState("");

  async function finish() {
    await saveProfile({ answers: draft.answers });
    clearDraft();
    navigate("/biblioteca", { replace: true });
  }

  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      await signIn({ username, email, password, register: true });
    } catch (requestError) {
      setError(requestError.message);
      setLoading(false);
      return;
    }
    // A conta já existe; se o perfil falhar, a pessoa pode tentar de novo sem perder as respostas.
    try {
      if (hasProfile) await finish();
      else navigate("/biblioteca", { replace: true });
    } catch (profileFailure) {
      setProfileError(profileFailure.message);
      setLoading(false);
    }
  }

  async function retryProfile() {
    setLoading(true);
    setProfileError("");
    try {
      await finish();
    } catch (profileFailure) {
      setProfileError(profileFailure.message);
      setLoading(false);
    }
  }

  if (alreadySignedIn.current) return <Navigate to="/biblioteca" replace />;

  return (
    <AuthLayout
      titleId="signup-title"
      title={t("auth.signupTitle")}
      subtitle={t("auth.signupSub")}
      footer={<><span>{t("auth.haveAccount")}</span><Link to="/entrar">{t("header.login")}</Link></>}
    >
          {hasProfile ? (
            <p className="auth-note">{t("auth.profileReady")}</p>
          ) : (
            <p className="auth-note">{t("auth.profileHint")} <Link to="/diagnostico">{t("auth.profileLink")}</Link></p>
          )}
          {profileError ? (
            <div className="auth-form" role="alert">
              <Alert variant="destructive" className="login-alert"><AlertDescription>{t("auth.profileFailed")} {profileError}</AlertDescription></Alert>
              <Button className="auth-submit" size="lg" onClick={retryProfile} disabled={loading}>
                {loading ? t("auth.saving") : t("auth.retry")}
              </Button>
              <button type="button" className="auth-linkbutton" onClick={() => navigate("/biblioteca", { replace: true })}>
                {t("auth.skipProfile")}
              </button>
            </div>
          ) : (
            <form className="auth-form" onSubmit={submit} aria-describedby={error ? "signup-error" : undefined}>
              <Field>
                <FieldLabel htmlFor="signup-username">{t("auth.username")}</FieldLabel>
                <Input id="signup-username" name="username" autoFocus autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="signup-email">{t("auth.email")}</FieldLabel>
                <Input id="signup-email" name="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="signup-password">{t("auth.password")}</FieldLabel>
                <div className="password-field">
                  <Input id="signup-password" name="password" type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} aria-describedby="signup-password-hint" />
                  <Button type="button" variant="ghost" size="sm" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-pressed={showPassword}>
                    {showPassword ? t("auth.hide") : t("auth.show")}
                  </Button>
                </div>
                <FieldDescription id="signup-password-hint" className="password-hint">{t("auth.passwordHint")}</FieldDescription>
              </Field>
              {error && <Alert id="signup-error" variant="destructive" className="login-alert"><AlertDescription>{error}</AlertDescription></Alert>}
              <Button className="auth-submit" type="submit" size="lg" disabled={loading}>
                {loading ? t("auth.wait") : hasProfile ? t("auth.signupSubmitProfile") : t("auth.signupSubmit")}
              </Button>
            </form>
          )}
    </AuthLayout>
  );
}
