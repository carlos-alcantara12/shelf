// Lombada feita da própria capa. Num livro de verdade a sobrecapa dá a volta: a lombada continua a borda esquerda
// da capa, com as mesmas cores e faixas. Por isso lemos só essa borda (uma faixa fina, sem a margem do scanner),
// juntamos cada linha numa cor e esticamos o resultado como textura da lombada. Assim a lombada tem a cara do livro
// sem mostrar um pedaço recortado da frente. A cor média da faixa decide a cor do título.
import { useEffect, useState } from "react";
import { inkFor } from "./coverColor";

const STORAGE_KEY = "shelf:cover-spines:v1";
const ROWS = 96;
const memory = new Map();
const pending = new Map();
let stored = null;

function readStore() {
  if (stored) return stored;
  try {
    stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    stored = {};
  }
  return stored;
}

function writeStore(url, spine) {
  const store = readStore();
  store[url] = spine;
  const keys = Object.keys(store);
  if (keys.length > 300) delete store[keys[0]];
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // sem armazenamento: o cache em memória basta
  }
}

const toHex = (r, g, b) => `#${[r, g, b].map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;

/** Lê a borda esquerda da capa e devolve { texture, color, ink }, ou null se a imagem não puder ser lida. */
function build(image) {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!width || !height) return null;
  // Pula os primeiros 2,5% (moldura, sombra do scanner) e lê os 7% seguintes: é o pedaço que encosta na lombada.
  const sourceX = Math.round(width * 0.025);
  const sourceWidth = Math.max(2, Math.round(width * 0.07));
  const sample = document.createElement("canvas");
  sample.width = 8;
  sample.height = ROWS;
  const sampleContext = sample.getContext("2d", { willReadFrequently: true });
  sampleContext.drawImage(image, sourceX, 0, sourceWidth, height, 0, 0, 8, ROWS);
  const { data } = sampleContext.getImageData(0, 0, 8, ROWS);

  // Uma cor por linha: as faixas horizontais da capa ficam, o ruído das letras some.
  const strip = document.createElement("canvas");
  strip.width = 1;
  strip.height = ROWS;
  const stripContext = strip.getContext("2d");
  const row = stripContext.createImageData(1, ROWS);
  let total = [0, 0, 0];
  for (let y = 0; y < ROWS; y += 1) {
    let r = 0;
    let g = 0;
    let b = 0;
    for (let x = 0; x < 8; x += 1) {
      const i = (y * 8 + x) * 4;
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
    }
    row.data.set([r / 8, g / 8, b / 8, 255], y * 4);
    total = [total[0] + r / 8, total[1] + g / 8, total[2] + b / 8];
  }
  stripContext.putImageData(row, 0, 0);
  const color = toHex(total[0] / ROWS, total[1] / ROWS, total[2] / ROWS);
  return { texture: strip.toDataURL("image/png"), color, ink: inkFor(color) };
}

function read(src) {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => {
      try {
        resolve(build(image));
      } catch {
        resolve(undefined); // canvas bloqueado: a imagem veio sem permissão de leitura
      }
    };
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** Se a cópia em cache veio sem permissão de leitura (carregada antes por um <img> comum), tenta uma vez sem cache. */
async function load(url) {
  const spine = await read(url);
  if (spine !== undefined) return spine;
  const retry = await read(`${url}${url.includes("?") ? "&" : "?"}spine=1`);
  return retry || null;
}

/** Lombada da capa ({ texture, color, ink }) ou null. Fica guardada por endereço de capa. */
export function coverSpine(url) {
  if (!url) return Promise.resolve(null);
  if (memory.has(url)) return Promise.resolve(memory.get(url));
  const saved = readStore()[url];
  if (saved) {
    memory.set(url, saved);
    return Promise.resolve(saved);
  }
  if (!pending.has(url)) {
    pending.set(
      url,
      load(url).then((spine) => {
        pending.delete(url);
        if (spine) {
          memory.set(url, spine);
          writeStore(url, spine);
        }
        return spine;
      }),
    );
  }
  return pending.get(url);
}

/** A lombada da capa assim que estiver pronta (já vem na hora quando está em cache). */
export function useCoverSpine(url) {
  const [spine, setSpine] = useState(() => (url && (memory.get(url) || readStore()[url])) || null);
  useEffect(() => {
    let active = true;
    coverSpine(url).then((value) => active && setSpine(value));
    return () => {
      active = false;
    };
  }, [url]);
  return spine;
}
