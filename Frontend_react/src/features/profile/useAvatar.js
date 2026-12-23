import { useEffect, useSyncExternalStore } from "react";
import { apiRequest } from "@/lib/api";

// Foto de perfil compartilhada entre o cabeçalho e a tela de perfil (uma busca por sessão).
let current = { token: null, avatar: null, loaded: false };
const listeners = new Set();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const SIZE = 256;
const MAX_INPUT = 15 * 1024 * 1024;

/** Corta a imagem em quadrado no centro e reduz para 256 px em JPEG (~20–40 KB). */
export async function fileToAvatar(file) {
  if (!file.type.startsWith("image/")) throw Object.assign(new Error("invalid"), { code: "invalid" });
  if (file.size > MAX_INPUT) throw Object.assign(new Error("too-big"), { code: "too-big" });
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw Object.assign(new Error("decode"), { code: "decode" });
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bitmap.close?.();
  return canvas.toDataURL("image/jpeg", 0.85);
}

export async function saveAvatar(avatar) {
  const data = await apiRequest("/auth/me/", { method: "PATCH", body: JSON.stringify({ avatar }) });
  current = { ...current, avatar: data.avatar || null, loaded: true };
  emit();
  return data.avatar;
}

/** Foto da conta logada (null se não houver). Recarrega quando a sessão troca de conta. */
export default function useAvatar(accessToken) {
  const snapshot = useSyncExternalStore(subscribe, () => current);

  useEffect(() => {
    if (!accessToken || current.token === accessToken) return;
    current = { token: accessToken, avatar: current.loaded ? current.avatar : null, loaded: false };
    apiRequest("/auth/me/")
      .then((data) => {
        if (current.token !== accessToken) return;
        current = { token: accessToken, avatar: data.avatar || null, loaded: true };
        emit();
      })
      .catch(() => {});
  }, [accessToken]);

  return accessToken ? snapshot.avatar : null;
}
