import { useRef, useState } from "react";
import { useAuth } from "@/app/AuthContext";
import { useToast } from "@/app/ToastContext";
import { useI18n } from "@/i18n/I18nContext";
import useAvatar, { fileToAvatar, saveAvatar } from "./useAvatar";

const ERRORS = { invalid: "profile.photoInvalid", "too-big": "profile.photoTooBig", decode: "profile.photoFailed" };

/** Foto de perfil: abre a galeria do aparelho (sem forçar a câmera), reduz no navegador e salva. */
export default function AvatarPicker({ username }) {
  const { accessToken } = useAuth();
  const avatar = useAvatar(accessToken);
  const { t } = useI18n();
  const toast = useToast();
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pick(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      await saveAvatar(await fileToAvatar(file));
      toast.notify({ title: t("profile.photoSaved") });
    } catch (failure) {
      setError(ERRORS[failure.code] ? t(ERRORS[failure.code]) : failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await saveAvatar("");
      toast.notify({ title: t("profile.photoRemoved") });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pf-photo">
      <button type="button" className={`pf-avatar${avatar ? " has-photo" : ""}`} onClick={() => inputRef.current?.click()} disabled={busy} aria-label={avatar ? t("profile.photoChange") : t("profile.photoAdd")}>
        {avatar ? <img src={avatar} alt="" /> : <span aria-hidden="true">{(username || "?").slice(0, 1).toUpperCase()}</span>}
        <span className="pf-avatar__badge" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M4 8h3l1.6-2.5h6.8L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.4" /></svg>
        </span>
      </button>
      <input ref={inputRef} type="file" accept="image/*" hidden onChange={pick} />
      {avatar && (
        <button type="button" className="pf-photo__remove" onClick={remove} disabled={busy}>{t("profile.photoRemove")}</button>
      )}
      {error && <p className="pf-photo__error" role="alert">{error}</p>}
    </div>
  );
}
