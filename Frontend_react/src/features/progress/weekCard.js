// Cartão da semana em PNG, desenhado num canvas com as fontes já carregadas na página (sem dependências).
const W = 1080;
const H = 1350;
const PAPER = "#f4eee3";
const INK = "#1b1a20";
const MUTED = "#6f675c";
const ACCENT = "#98543f";
const SERIF = '"Cormorant Garamond", Georgia, serif';
const SANS = 'Manrope, "Helvetica Neue", Arial, sans-serif';

/** Quebra o texto em linhas que cabem em `width`; corta com reticências depois de `maxLines`. */
function wrap(ctx, text, width, maxLines) {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= width || !line) line = test;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last && ctx.measureText(`${last}…`).width > width) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last.trimEnd()}…`;
    return kept;
  }
  return lines;
}

function loadImage(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

const amount = (value, one, many) => `${Number(value).toLocaleString("pt-BR")} ${value === 1 ? one : many}`;
const minutesText = (value) => (value >= 60 ? `${Math.floor(value / 60)}h${String(value % 60).padStart(2, "0")}` : `${value} min`);

/**
 * @param {{ range: string, pages: number, minutes: number, days: boolean[], book?: {title: string, author: string, cover_url?: string, pages: number}, note?: {text: string, book_title: string, page?: number} }} week
 * @returns {Promise<Blob>}
 */
export async function drawWeekCard(week) {
  await document.fonts?.ready;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(27, 26, 32, 0.12)";
  ctx.lineWidth = 2;
  ctx.strokeRect(40, 40, W - 80, H - 80);

  const left = 100;
  ctx.fillStyle = ACCENT;
  ctx.font = `700 28px ${SANS}`;
  ctx.fillText("MINHA SEMANA DE LEITURA", left, 150);
  ctx.fillStyle = MUTED;
  ctx.font = `500 30px ${SANS}`;
  ctx.fillText(week.range, left, 196);

  // Números principais (sem serifa: a Cormorant usa algarismos que descem abaixo da linha).
  ctx.fillStyle = INK;
  ctx.font = `700 168px ${SANS}`;
  ctx.fillText(Number(week.pages).toLocaleString("pt-BR"), left - 8, 380);
  ctx.font = `500 40px ${SANS}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(week.pages === 1 ? "página lida" : "páginas lidas", left, 450);

  const activeDays = week.days.filter(Boolean).length;
  ctx.fillStyle = INK;
  ctx.font = `700 60px ${SANS}`;
  ctx.fillText(minutesText(week.minutes), left, 575);
  ctx.fillText(`${activeDays}/7`, left + 440, 575);
  ctx.fillStyle = MUTED;
  ctx.font = `500 28px ${SANS}`;
  ctx.fillText("de leitura", left, 622);
  ctx.fillText(activeDays === 1 ? "dia com leitura" : "dias com leitura", left + 440, 622);

  // Faixa dos dias.
  "STQQSSD".split("").forEach((letter, index) => {
    const x = left + index * 126;
    ctx.beginPath();
    ctx.arc(x + 40, 700, 36, 0, Math.PI * 2);
    ctx.fillStyle = week.days[index] ? INK : "rgba(27, 26, 32, 0.08)";
    ctx.fill();
    ctx.fillStyle = week.days[index] ? PAPER : MUTED;
    ctx.font = `700 26px ${SANS}`;
    ctx.textAlign = "center";
    ctx.fillText(letter, x + 40, 709);
    ctx.textAlign = "left";
  });

  let y = 790;
  if (week.book) {
    const cover = await loadImage(week.book.cover_url);
    const coverW = 140;
    const coverH = 210;
    if (cover && cover.naturalWidth > 10) {
      ctx.save();
      ctx.shadowColor = "rgba(27, 26, 32, 0.35)";
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 10;
      ctx.drawImage(cover, left, y, coverW, coverH);
      ctx.restore();
    } else {
      // Capa indisponível (a fonte não libera a imagem para o canvas): uma lombada com o título.
      ctx.fillStyle = ACCENT;
      ctx.fillRect(left, y, coverW, coverH);
      ctx.fillStyle = PAPER;
      ctx.font = `600 26px ${SERIF}`;
      wrap(ctx, week.book.title, coverW - 28, 4).forEach((line, index) => ctx.fillText(line, left + 14, y + 44 + index * 30));
    }
    const textX = left + coverW + 40;
    const textW = W - textX - 100;
    ctx.fillStyle = MUTED;
    ctx.font = `700 24px ${SANS}`;
    ctx.fillText("LIVRO DA SEMANA", textX, y + 36);
    ctx.fillStyle = INK;
    ctx.font = `600 52px ${SERIF}`;
    const titleLines = wrap(ctx, week.book.title, textW, 2);
    titleLines.forEach((line, index) => ctx.fillText(line, textX, y + 96 + index * 56));
    ctx.fillStyle = MUTED;
    ctx.font = `500 28px ${SANS}`;
    const after = y + 96 + titleLines.length * 56;
    ctx.fillText(wrap(ctx, week.book.author || "", textW, 1)[0] || "", textX, after);
    ctx.fillStyle = ACCENT;
    ctx.fillText(`+${amount(week.book.pages, "página", "páginas")}`, textX, after + 44);
    y += coverH + 40;
  }

  // A citação termina antes da marca do rodapé (que fica em H - 90).
  if (week.note) {
    ctx.fillStyle = ACCENT;
    ctx.font = `600 90px ${SERIF}`;
    ctx.fillText("“", left - 8, y + 50);
    ctx.fillStyle = INK;
    ctx.font = `italic 500 36px ${SERIF}`;
    const lineH = 44;
    const room = Math.max(1, Math.floor((H - 150 - y - 48) / lineH));
    const lines = wrap(ctx, week.note.text, W - left * 2 - 50, Math.min(3, room));
    lines.forEach((line, index) => ctx.fillText(line, left + 50, y + 40 + index * lineH));
    ctx.fillStyle = MUTED;
    ctx.font = `500 24px ${SANS}`;
    ctx.fillText(`${week.note.book_title}${week.note.page ? `, pág. ${week.note.page}` : ""}`, left + 50, y + 40 + lines.length * lineH + 8);
  }

  ctx.fillStyle = INK;
  ctx.font = `600 44px ${SERIF}`;
  ctx.fillText("Shelf.", left, H - 90);

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Não deu para gerar a imagem."))), "image/png"));
}

/** Compartilha pelo menu do aparelho quando dá; senão baixa o PNG. Devolve "shared", "downloaded" ou "cancelled". */
export async function shareOrDownload(blob, fileName) {
  const file = new File([blob], fileName, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Minha semana de leitura" });
      return "shared";
    } catch (error) {
      if (error.name === "AbortError") return "cancelled";
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}
