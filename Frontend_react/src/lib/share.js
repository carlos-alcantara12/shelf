// Compartilhar um texto pelo menu do próprio sistema (celular e navegadores que oferecem); onde não há,
// copia o texto para a pessoa colar onde quiser. Nada passa por servidor do Shelf.

function copyWithSelection(text) {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}

/** Copia o texto. A API de área de transferência só existe em https ou localhost; fora disso, usa a seleção. */
export async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Sem permissão: tenta do jeito antigo.
    }
  }
  return copyWithSelection(text);
}

/**
 * Abre o menu de compartilhar com o texto, ou copia quando não há menu.
 * Resultado: "shared", "cancelled" (a pessoa fechou o menu), "copied" ou "failed".
 */
export async function shareText({ title, text }) {
  if (navigator.share) {
    try {
      await navigator.share({ title, text });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
    }
  }
  return (await copyText(text)) ? "copied" : "failed";
}

/** Aviso para cada resultado (null quando não há o que avisar). */
export function shareNotice(result) {
  if (result === "copied") return { title: "Texto copiado", description: "Cole onde quiser compartilhar." };
  if (result === "failed") return { title: "Não deu para compartilhar", description: "Seu navegador não permitiu copiar o texto." };
  return null;
}
