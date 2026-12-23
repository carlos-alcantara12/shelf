import { useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n/I18nContext";
import { forgetSessionExpired, getStoredUsername, sessionExpired } from "@/lib/api";
import AuthLayout from "./AuthLayout";

/** Entrar com uma conta existente. Quem não tem conta é levado ao diagnóstico, que termina no cadastro. */
export default function LoginPage() {
  const { t } = useI18n();
  const { isAuthenticated, signIn } = useAuth();
  const [username, setUsername] = useState(() => getStoredUsername());
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expired] = useState(sessionExpired);
  useEffect(() => forgetSessionExpired(), []);
  const location = useLocation();
  const from = location.state?.from;
  const returnTo = from?.pathname ? `${from.pathname}${from.search || ""}` : "/biblioteca";

  async function submitAccess(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      await signIn({ username, password });
      setPassword("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  if (isAuthenticated) return <Navigate to={returnTo} replace />;

  return (
    <AuthLayout
      titleId="login-title"
      title={t("auth.loginTitle")}
      subtitle={t("auth.loginSub")}
      footer={<><span>{t("auth.newHere")}</span><Link to="/diagnostico">{t("auth.createAccount")}</Link></>}
    >
      <form className="auth-form" onSubmit={submitAccess} aria-describedby={error ? "login-error" : undefined}>
        {expired && !error && (
          <Alert className="login-alert" role="status"><AlertDescription>{t("auth.expired")}</AlertDescription></Alert>
        )}
        <Field>
          <FieldLabel htmlFor="login-username">{t("auth.username")}</FieldLabel>
          <Input id="login-username" name="username" autoFocus autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="login-password">{t("auth.password")}</FieldLabel>
          <div className="password-field">
            <Input id="login-password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
            <Button type="button" variant="ghost" size="sm" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-pressed={showPassword}>
              {showPassword ? t("auth.hide") : t("auth.show")}
            </Button>
          </div>
        </Field>
        {error && <Alert id="login-error" variant="destructive" className="login-alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <Button className="auth-submit" type="submit" size="lg" disabled={loading}>
          {loading ? t("auth.wait") : t("auth.loginSubmit")}
        </Button>
      </form>
    </AuthLayout>
  );
}
