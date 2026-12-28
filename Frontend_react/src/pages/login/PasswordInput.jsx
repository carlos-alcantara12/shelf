import { useState } from "react";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n/I18nContext";

const EYE = "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z";
const SLASH = "M4 4l16 16";

/**
 * Campo de senha com o olho para mostrar ou esconder e o aviso de Caps Lock ligado
 * (o erro mais comum de senha "errada" que está certa).
 */
export default function PasswordInput({ id, describedBy, ...props }) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const capsId = `${id}-caps`;

  function checkCaps(event) {
    if (typeof event.getModifierState === "function") setCapsLock(event.getModifierState("CapsLock"));
  }

  return (
    <>
      <div className="password-field">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          aria-describedby={[describedBy, capsLock ? capsId : null].filter(Boolean).join(" ") || undefined}
          onKeyDown={checkCaps}
          onKeyUp={checkCaps}
          onBlur={() => setCapsLock(false)}
          {...props}
        />
        <button
          type="button"
          className="auth-eye"
          onClick={() => setVisible((value) => !value)}
          aria-pressed={visible}
          aria-label={visible ? t("auth.hidePassword") : t("auth.showPassword")}
          aria-controls={id}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={EYE} />
            <circle cx="12" cy="12" r="3" />
            {visible && <path d={SLASH} />}
          </svg>
        </button>
      </div>
      {capsLock && (
        <p id={capsId} className="auth-caps" role="status">
          {t("auth.capsLock")}
        </p>
      )}
    </>
  );
}
