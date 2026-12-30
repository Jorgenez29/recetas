'use strict';

/* =========================================================
 * Leer una receta desde una foto, dentro del propio iPhone: letra impresa y letra a mano.
 *
 * El trabajo lo hace ocr/lector.js en otro hilo. La primera vez descarga ~15 MB y luego
 * funciona sin conexión. La foto no sale del iPhone.
 * El texto leído va al cuadro de «Receta escrita» para revisarlo antes de rellenar.
 * ========================================================= */

let ocrThread = null;
let ocrRest = 0;
let ocrUsed = false; // ¿ya ha leído alguna foto? (para avisar de que la primera tarda más)

/** La foto derecha y a un tamaño cómodo para leer (ni enorme ni diminuta). */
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
  const long = Math.max(img.width, img.height);
  const scale = long > 2400 ? 2400 / long : 1;
  const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/**
 * Lee el texto de una foto. `onProgress(texto, fracción)` va contando cómo va.
 * La primera vez tarda más porque descarga el lector.
 */
async function readRecipePhoto(file, onProgress = () => {}) {
  onProgress('Preparando la foto…', null);
  const image = await prepareRecipeImage(file);
  onProgress(ocrUsed ? 'Preparando el lector…' : 'Preparando el lector (la primera vez tarda un poco)…', null);
  ocrThread ||= new Worker(new URL('ocr/lector.js', location.href), { type: 'module' });
  const thread = ocrThread;
  clearTimeout(ocrRest);
  try {
    const text = await new Promise((resolve, reject) => {
      thread.onmessage = ({ data }) => {
        if (data.error) reject(new Error(data.error));
        else if (data.text != null) resolve(data.text);
        else onProgress('Leyendo la foto…', data.progress);
      };
      thread.onerror = (e) => reject(new Error(e.message || 'No se pudo cargar el lector'));
      thread.postMessage({ image }, [image.data.buffer]);
    });
    ocrUsed = true;
    // Ocupa bastante memoria: si no se usa en un minuto, se cierra (volver a abrirlo es rápido).
    ocrRest = setTimeout(() => { thread.terminate(); if (ocrThread === thread) ocrThread = null; }, 60000);
    return text;
  } catch (e) {
    thread.terminate(); // se vuelve a preparar en el siguiente intento
    ocrThread = null;
    throw e;
  }
}
