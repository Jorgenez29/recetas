'use strict';

/* =========================================================
 * Retratos de la familia (dibujo propio, estilo «volumen suave» como los ingredientes):
 * la madre y sus dos hijos. Se ven dentro del círculo de color de cada uno.
 * ========================================================= */

const PORTRAIT_SKIN = '#f1c7a5';
const PORTRAIT_INK = '#3b2a22';

/** Cara común: cuello, orejas, cabeza, ojos, sonrisa y mejillas. */
function portraitFace(skin = PORTRAIT_SKIN) {
  return `
    ${P('M27.5 39h9v7.5c-2.5 2-6.5 2-9 0z', dk(skin, 0.12))}
    ${SC(21.6, 31.5, 2.6, skin)}${SC(42.4, 31.5, 2.6, skin)}
    ${SE(32, 30, 10.6, 12.2, skin)}
    ${E(27.6, 31.4, 1.25, 1.55, PORTRAIT_INK)}${E(36.4, 31.4, 1.25, 1.55, PORTRAIT_INK)}
    ${C(28.0, 30.9, 0.42, '#fff')}${C(36.8, 30.9, 0.42, '#fff')}
    ${L('M29 36.2c1.8 1.8 4.2 1.8 6 0', '#a4503e', 1.4)}
    ${C(25.4, 35.2, 2, '#ef8f8a', 0.32)}${C(38.6, 35.2, 2, '#ef8f8a', 0.32)}`;
}

const PORTRAITS = {
  /** La madre: media melena ondulada, pendientes y delantal de cocina. */
  madre: () => `
    ${S('M17.5 33c-2.5-12 4-22 14.5-22s17 10 14.5 22c1.2 6-.6 11-4 13.5.8-6-.6-12-3-15H24.5c-2.4 3-3.8 9-3 15-3.4-2.5-5.2-7.5-4-13.5z', '#6b4430')}
    ${S('M9 64c2-12 10.5-17.5 23-17.5S53 52 55 64z', '#f2ebe3')}
    ${P('M24 47.5l3.5 16.5h9l3.5-16.5c-2.5-.8-5.2-1-8-1s-5.5.2-8 1z', '#e3a1a0')}
    ${L('M25 47.5l-3-7M39 47.5l3-7', '#e3a1a0', 1.6)}
    ${portraitFace()}
    ${S('M21 29.5c0-10 5-15.5 11-15.5 7 0 12 5 12 14-3.5-1-6.5-3.5-8.5-7-3 4-8 7-14.5 8.5z', '#6b4430')}
    ${L('M24 21c2-2 4-3 6.5-3.4', '#8a5a40', 1.3, 0.8)}
    ${SC(21.3, 37, 1.3, '#e8b84a')}${SC(42.7, 37, 1.3, '#e8b84a')}`,
  /** El hijo: pelo corto hacia arriba y jersey. */
  hijo: () => `
    ${S('M9 64c2-12 10.5-17.5 23-17.5S53 52 55 64z', '#5a8fc4')}
    ${P('M26 47.2c1.6 3 3.6 4.4 6 4.4s4.4-1.4 6-4.4c-1.9-.5-3.9-.7-6-.7s-4.1.2-6 .7z', '#f2ebe3')}
    ${portraitFace()}
    ${S('M21.2 29c-1.4-9.5 3.8-16 10.8-16 5.2 0 7.8 1.6 9.4 3.6 2.6.4 3.6 4.2 2.4 12.4-1.2-3.4-2.4-5.6-4.8-6.6-3.4 1.4-9.4 1.8-13.6.6-1.8 1.8-3.2 3.8-4.2 6z', '#4a3326')}
    ${L('M27 16.8c2.6-1.4 6-1.8 9-.8', '#6b4a37', 1.2, 0.8)}`,
  /** La hija: melena larga con raya al lado y blusa. */
  hija: () => `
    ${S('M18.5 31c-1.2-11.5 5-19 13.5-19s14.7 7.5 13.5 19v17.5c0 3.4-3 5.2-6 4.2l-1.4-15H25.9l-1.4 15c-3 1-6-.8-6-4.2z', '#8a5534')}
    ${S('M9 64c2-12 10.5-17.5 23-17.5S53 52 55 64z', '#f3c27a')}
    ${P('M27 46.8c1.4 2.4 3 3.4 5 3.4s3.6-1 5-3.4c-1.6-.4-3.3-.6-5-.6s-3.4.2-5 .6z', dk('#f3c27a', 0.12))}
    ${portraitFace()}
    ${S('M21 30c-.4-9.6 4.8-15.4 11.6-15.4 6.8 0 11.6 5 11.4 13.6-5.2-1-9.8-3.8-12.6-8-2.4 4.4-6 7.8-10.4 9.8z', '#8a5534')}
    ${L('M33 16c3.4.4 6.4 2.4 8 5.6', '#a86e48', 1.2, 0.8)}`,
};

/** El retrato listo para meterlo en el círculo del usuario. */
const portraitCache = new Map();
function portraitSVG(kind) {
  if (!PORTRAITS[kind]) return '';
  if (!portraitCache.has(kind)) portraitCache.set(kind, `<svg class="av-svg" viewBox="0 0 64 64" aria-hidden="true">${PORTRAITS[kind]()}</svg>`);
  return portraitCache.get(kind);
}
