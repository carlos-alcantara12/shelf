/*
 * Sons das notificações, sintetizados com Web Audio (sem arquivos para baixar).
 *
 * Referências: Material Design ("Applying sound to UI"), guia de som do Windows e o guia de sons de UX da Toptal:
 * som só onde ajuda, curto, suave e agradável de ouvir várias vezes; a comemoração pode ser um pouco mais rica
 * que a confirmação; o som acompanha o aviso visual (nunca substitui) e a pessoa pode desligar.
 *
 * Navegadores só liberam áudio depois de um gesto da pessoa (clique ou tecla). O primeiro gesto na página prepara
 * o áudio; a partir daí o aviso de meta toca mesmo com a aba em segundo plano — útil para quem lê um livro físico
 * longe da tela.
 */

const KEY = "shelf:sons";
let context = null;

export function getSoundEnabled() {
  try {
    return window.localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled) {
  try {
    window.localStorage.setItem(KEY, enabled ? "on" : "off");
  } catch {
    // Sem armazenamento, a escolha vale só até recarregar a página.
  }
}

function audio() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return null;
  if (!context) context = new AudioContext();
  return context;
}

/** Prepara o áudio no primeiro gesto da pessoa, para que avisos agendados (meta batida) possam tocar depois. */
export function unlockAudioOnFirstGesture() {
  const unlock = () => {
    const ctx = audio();
    if (ctx?.state === "suspended") ctx.resume().catch(() => {});
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
  return unlock;
}

/** Uma nota de sino: fundamental + harmônico leve, ataque curto e queda exponencial. */
function bell(ctx, out, frequency, start, length, level) {
  const partials = [
    [1, 1, "sine"],
    [2, 0.28, "sine"],
    [3.01, 0.08, "triangle"],
  ];
  for (const [ratio, weight, type] of partials) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency * ratio;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level * weight, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length / ratio ** 0.5);
    osc.connect(gain).connect(out);
    osc.start(start);
    osc.stop(start + length + 0.05);
  }
}

// Notas em Hz. Comemoração: arpejo maior subindo (sol, dó, mi, sol); confirmação: duas notas rápidas.
const SOUNDS = {
  celebrate: { notes: [783.99, 1046.5, 1318.51, 1567.98], gap: 0.085, length: 1.3, level: 0.16 },
  success: { notes: [1046.5, 1567.98], gap: 0.06, length: 0.32, level: 0.07 },
};

/** Toca o som do tipo de aviso (celebrate | success). `force` ignora a preferência (botão "Ouvir"). */
export function playSound(kind, { force = false } = {}) {
  if (!force && !getSoundEnabled()) return;
  const sound = SOUNDS[kind];
  const ctx = sound && audio();
  if (!ctx) return;
  const play = () => {
    const out = ctx.createGain();
    out.gain.value = 0.9;
    out.connect(ctx.destination);
    const now = ctx.currentTime + 0.02;
    sound.notes.forEach((frequency, index) => bell(ctx, out, frequency, now + index * sound.gap, sound.length, sound.level));
  };
  if (ctx.state === "running") play();
  // Ainda suspenso: toca assim que o navegador liberar (sem gesto da pessoa, fica em silêncio).
  else ctx.resume().then(() => ctx.state === "running" && play(), () => {});
}
