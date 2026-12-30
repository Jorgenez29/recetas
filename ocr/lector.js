/* =========================================================
 * El lector de fotos, en su propio hilo para no parar la pantalla.
 * 1) buscar.onnx encuentra los renglones; 2) leer.onnx da las letras de cada uno;
 * 3) palabras.js las convierte en palabras en español. Todo dentro del iPhone.
 * ========================================================= */
import * as ort from './ort.wasm.min.mjs';
import { Lexicon, WordReader } from './palabras.js';
import { findBoxes, layout } from './renglones.js';

const HEIGHT = 48; // alto de renglón que espera el modelo
const DETECT = 1600; // lado mayor de la foto al buscar renglones

ort.env.wasm.numThreads = 1; // GitHub Pages no permite usar varios
ort.env.wasm.wasmPaths = new URL('./', import.meta.url).href;

const get = async (name) => {
  const res = await fetch(new URL(name, import.meta.url));
  if (!res.ok) throw new Error(`No se ha podido descargar ${name}`);
  return res;
};
const model = async (name) => ort.InferenceSession.create(new Uint8Array(await (await get(name)).arrayBuffer()), { executionProviders: ['wasm'] });

let readyP = null;
const ready = () => (readyP ||= (async () => {
  const [letters, words] = await Promise.all(['letras.txt', 'palabras.txt'].map(async (n) => (await get(n)).text()));
  const find = await model('buscar.onnx');
  const read = await model('leer.onnx');
  return { find, read, reader: new WordReader(letters, new Lexicon(words)) };
})().catch((e) => { readyP = null; throw e; }));

/** Un punto de la foto, mezclando los cuatro píxeles de alrededor. */
function sample(img, x, y, out, at, plane) {
  const { data, width: W, height: H } = img;
  x = Math.max(0, Math.min(W - 1.001, x));
  y = Math.max(0, Math.min(H - 1.001, y));
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
  const k = (y0 * W + x0) * 4, r = k + 4, d = k + W * 4;
  for (let c = 0; c < 3; c++) {
    const v = (data[k + c] * (1 - fx) + data[r + c] * fx) * (1 - fy) + (data[d + c] * (1 - fx) + data[d + 4 + c] * fx) * fy;
    out[at + (2 - c) * plane] += v; // el modelo quiere azul, verde, rojo
  }
}

/** Recorta un renglón (enderezado) a 48 de alto. */
function crop(img, b) {
  const w = Math.max(HEIGHT, Math.round((b.w * HEIGHT) / b.h));
  const plane = w * HEIGHT;
  const out = new Float32Array(3 * plane);
  const step = b.h / HEIGHT;
  const n = Math.max(1, Math.min(4, Math.round(step))); // varias muestras por punto si se reduce mucho
  const c = Math.cos(b.a), s = Math.sin(b.a);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < w; x++) {
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const u = (x + (i + 0.5) / n) * step - b.w / 2, v = (y + (j + 0.5) / n) * step - b.h / 2;
          sample(img, b.cx + u * c - v * s - 0.5, b.cy + u * s + v * c - 0.5, out, y * w + x, plane);
        }
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = out[i] / (n * n * 127.5) - 1;
  return new ort.Tensor('float32', out, [1, 3, HEIGHT, w]);
}

async function boxesOf(find, img) {
  const long = Math.max(img.width, img.height), short = Math.min(img.width, img.height);
  const scale = Math.min(Math.max(1, 736 / short), DETECT / long);
  const W = Math.max(32, Math.round((img.width * scale) / 32) * 32), H = Math.max(32, Math.round((img.height * scale) / 32) * 32);
  const plane = W * H, x = new Float32Array(3 * plane), sx = img.width / W, sy = img.height / H;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) sample(img, (i + 0.5) * sx - 0.5, (j + 0.5) * sy - 0.5, x, j * W + i, plane);
  for (let i = 0; i < x.length; i++) x[i] = x[i] / 127.5 - 1;
  const res = await find.run({ [find.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, H, W]) });
  const map = res[find.outputNames[0]].data;
  // De vuelta al tamaño de la foto (sx y sy son casi iguales).
  return findBoxes(map, W, H).map((b) => ({ cx: b.cx * sx, cy: b.cy * sy, w: b.w * sx, h: b.h * sy, a: b.a }));
}

async function readImage(img, progress) {
  const { find, read, reader } = await ready();
  progress(0);
  const boxes = await boxesOf(find, img);
  progress(0.3);
  const blocks = layout(boxes);
  let done = 0;
  const out = [];
  for (const rows of blocks) {
    // Un hueco mayor de lo normal entre renglones es un punto y aparte.
    const gaps = rows.slice(1).map((r, i) => r.y - rows[i].y).sort((a, b) => a - b);
    const usual = gaps[gaps.length >> 2] || 0;
    if (out.length) out.push('');
    for (let i = 0; i < rows.length; i++) {
      if (i && rows[i].y - rows[i - 1].y > usual * 1.28) out.push('');
      const parts = [];
      for (const b of rows[i].boxes) {
        const res = await read.run({ [read.inputNames[0]]: crop(img, b) });
        const t = res[read.outputNames[0]];
        parts.push(reader.line(t.data, t.dims[1]));
        progress(0.3 + (0.7 * ++done) / boxes.length);
      }
      const line = parts.filter(Boolean).join(' ');
      if (line) out.push(line);
    }
  }
  return out.join('\n');
}

addEventListener('message', async ({ data: { image } }) => {
  try {
    await ready();
    const text = await readImage(image, (f) => postMessage({ progress: f }));
    postMessage({ text });
  } catch (e) {
    postMessage({ error: String((e && e.message) || e) });
  }
});
