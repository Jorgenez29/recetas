'use strict';

/* =========================================================
 * Leer una receta desde una foto, dentro del propio iPhone.
 *
 * Usa Tesseract (carpeta ocr/): la primera vez descarga ~6 MB y luego funciona sin conexión.
 * Lee bien la letra impresa (libros, revistas, recetas de internet); la letra a mano, regular.
 * El texto leído va al cuadro de «Receta escrita» para revisarlo antes de rellenar.
 * ========================================================= */

const OCR_DIR = new URL('ocr/', location.href).href;
let ocrWorkerP = null;
let ocrProgress = null;

function loadScriptOnce(src) {
  if (document.querySelector(`script[data-src="${src}"]`)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.dataset.src = src;
    s.onload = resolve;
    s.onerror = () => { s.remove(); reject(new Error('No se pudo cargar el lector')); };
    document.head.append(s);
  });
}

/** El lector, preparado una sola vez (y reutilizado para las siguientes fotos). */
function ocrWorker() {
  if (!ocrWorkerP) {
    ocrWorkerP = (async () => {
      await loadScriptOnce(`${OCR_DIR}tesseract.min.js`);
      return Tesseract.createWorker('spa', 1, {
        workerPath: `${OCR_DIR}worker.min.js`,
        corePath: OCR_DIR,
        langPath: OCR_DIR,
        workerBlobURL: false,
        logger: (m) => ocrProgress?.(m),
      });
    })().catch((e) => { ocrWorkerP = null; throw e; });
  }
  return ocrWorkerP;
}

/** La foto en gris, con más contraste y a un tamaño cómodo para leer (ni enorme ni diminuta). */
async function prepareRecipeImage(file) {
  let img;
  try {
    img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    img = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const i = new Image();
      i.onload = () => { URL.revokeObjectURL(url); resolve(i); };
      i.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se puede abrir la foto')); };
      i.src = url;
    });
  }
  const w0 = img.width, h0 = img.height;
  const long = Math.max(w0, h0);
  const scale = long > 2400 ? 2400 / long : long < 1400 ? 1400 / long : 1;
  const w = Math.round(w0 * scale), h = Math.round(h0 * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  // Estira el contraste entre el 2 % más oscuro y el 2 % más claro (papel amarillento, poca luz…).
  const hist = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) {
    const l = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000 | 0;
    px[i] = l;
    hist[l]++;
  }
  const total = w * h;
  let lo = 0, hi = 255, acc = 0;
  for (; lo < 255 && (acc += hist[lo]) < total * 0.02; lo++);
  acc = 0;
  for (; hi > 0 && (acc += hist[hi]) < total * 0.02; hi--);
  const range = Math.max(1, hi - lo);
  for (let i = 0; i < px.length; i += 4) {
    const v = Math.max(0, Math.min(255, ((px[i] - lo) * 255) / range));
    px[i] = px[i + 1] = px[i + 2] = v;
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

/** Arregla lo típico del lector: líneas de basura, comillas raras, «l/2» por «1/2»… */
function cleanOcrText(text) {
  return String(text || '')
    .replace(/[“”«»]/g, '"').replace(/[‘’]/g, "'")
    .split('\n')
    .map((l) => l.replace(/^[|¦!\]\[_~]+\s*/, '').replace(/\s+/g, ' ').trim())
    .map((l) => l.replace(/\b[lI](\/[234])\b/g, '1$1').replace(/^[lI]\s+(?=[a-záéíóúñ])/, '1 '))
    .filter((l) => !l || (l.match(/[a-záéíóúñ0-9]/gi) || []).length >= 2)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Lee el texto de una foto. `onProgress(texto, fracción)` va contando cómo va.
 * La primera vez tarda más porque descarga el lector.
 */
async function readRecipePhoto(file, onProgress = () => {}) {
  const first = !ocrWorkerP;
  ocrProgress = (m) => {
    if (m.status === 'recognizing text') onProgress('Leyendo la foto…', m.progress);
    else if (/loading|initializ/.test(m.status)) onProgress(first ? 'Preparando el lector (la primera vez tarda un poco)…' : 'Preparando el lector…', null);
  };
  onProgress('Preparando la foto…', null);
  const [worker, canvas] = await Promise.all([ocrWorker(), prepareRecipeImage(file)]);
  onProgress('Leyendo la foto…', 0);
  const { data } = await worker.recognize(canvas);
  ocrProgress = null;
  return cleanOcrText(data.text);
}
