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
import PasswordInput from "./PasswordInput";

/** Entrar com uma conta existente. Quem não tem conta é levado ao diagnóstico, que termina no cadastro. */
export default function LoginPage() {
  const { t } = useI18n();
  const { isAuthenticated, signIn } = useAuth();
  const [username, setUsername] = useState(() => getStoredUsername());
  const [password, setPassword] = useState("");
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
      footer={<><span>{t("auth.newHere")}</span><Link to="/comecar">{t("auth.createAccount")}</Link></>}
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
          <PasswordInput
            id="login-password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            aria-invalid={error ? true : undefined}
            describedBy={error ? "login-error" : undefined}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        {error && <Alert id="login-error" variant="destructive" className="login-alert" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <Button className="auth-submit" type="submit" size="lg" disabled={loading} aria-busy={loading || undefined}>
          {loading && <span className="auth-spinner" aria-hidden="true" />}
          {loading ? t("auth.wait") : t("auth.loginSubmit")}
          {!loading && (
            <svg className="auth-submit__arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11m-4-4 4 4-4 4" /></svg>
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}
