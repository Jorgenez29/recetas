'use strict';

/* =========================================================
 * Cantidades de los ingredientes al cambiar las raciones.
 * - Lo que se pesa con precisión (harina, azúcar, levadura…) se ajusta al gramo.
 * - El resto de pesos y líquidos se redondea a cifras normales: 120 g, no 123 g.
 * - Lo que se cuenta va en unidades enteras (huevos, dientes de ajo) o en medias (½ cebolla).
 * - Las cucharadas, tazas, sobres… en medias (en cuartos si es algo de repostería).
 * - Se ajusta el singular o plural: «1 diente de ajo», «2 limones».
 * ========================================================= */

const FRAC_GLYPHS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
const QTY = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?(?:\s?[½¼¾⅓⅔])?|[½¼¾⅓⅔])`;
const LEAD_RE = new RegExp(String.raw`^(\s*)(${QTY})(?:(\s*(?:-|–|a)\s*)(${QTY}))?`);
const UNIT_RE = /^(\s*)([a-záéíóúüñ]+)\.?(?=[\s,;:)]|$)/i;

/** Unidades reconocidas: tipo, paso de redondeo y factor a gramos o mililitros. */
const UNIT_TABLE = [
  [/^(kg|kgs|kilos?|kilogramos?)$/i, { kind: 'mass', factor: 1000 }],
  [/^(g|gr|grs|gramos?)$/i, { kind: 'mass', factor: 1 }],
  [/^mg$/i, { kind: 'mass', factor: 0.001 }],
  [/^(l|lt|litros?)$/i, { kind: 'vol', factor: 1000 }],
  [/^dl$/i, { kind: 'vol', factor: 100 }],
  [/^cl$/i, { kind: 'vol', factor: 10 }],
  [/^ml$/i, { kind: 'vol', factor: 1 }],
  [/^(cucharadas?|cucharaditas?|cdas?|cdtas?|cucharadas?soperas?)$/i, { kind: 'measure', step: 0.5 }],
  [/^(tazas?|vasos?|medidas?|sobres?|puñados?|ramas?|ramitas?|chorros?|copas?)$/i, { kind: 'measure', step: 0.5 }],
  [/^(pizcas?|hojas?|rodajas?|lonchas?|rebanadas?|latas?|botes?|tarrinas?|paquetes?|chorritos?|cubitos?|pastillas?|piezas?|unidades?)$/i, { kind: 'measure', step: 1 }],
];

/** Lo que se pesa o mide con precisión (sobre todo repostería y especias). */
const PRECISE_RE = /\b(harinas?|azucar|levadura|mantequilla|margarina|cacao|chocolate|maicena|fecula|bicarbonato|gelatina|agar|sal|pimienta|canela|comino|pimenton|curcuma|nuez moscada|vainilla|especias?|polvo|polvos|almendra molida|coco rallado|miel|sirope|cafe|masa madre|azafran|oregano|tomillo|romero|curry|jengibre|cardamomo|anis|clavo molido|glucosa|edulcorante|stevia)\b/;

/** Lo que solo se cuenta entero (no se pone medio huevo). */
const WHOLE_RE = /^(huevos?|yemas?|claras?|dientes?|yogures?|yogurs?|yogurt?s?|hojas?|clavos?|granos?|galletas?|bizcochos?|rebanadas?|lonchas?|salchichas?|guindillas?|cayenas?|tortillas?|obleas?|langostinos?|gambas?|mejillones?|almejas?|nueces|nuez|alb[oó]ndigas?)\b/i;

const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function parseNum(q) {
  q = q.trim();
  let m = q.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (m) return +m[3] ? +m[1] + m[2] / m[3] : NaN;
  m = q.match(/^(\d+)\/(\d+)$/);
  if (m) return +m[2] ? m[1] / m[2] : NaN;
  m = q.match(/^(\d+(?:[.,]\d+)?)?\s?([½¼¾⅓⅔])?$/);
  if (m && (m[1] || m[2])) return (m[1] ? parseFloat(m[1].replace(',', '.')) : 0) + (m[2] ? FRAC_GLYPHS[m[2]] : 0);
  return NaN;
}

function findUnit(word) {
  for (const [re, info] of UNIT_TABLE) if (re.test(word)) return info;
  return null;
}

const roundTo = (v, step) => Math.max(step, Math.round(v / step) * step);

/** Paso de redondeo para gramos o mililitros. */
function baseStep(v, precise) {
  if (precise) return v < 10 ? 0.5 : 1;
  if (v < 50) return 5;
  if (v < 200) return 10;
  if (v < 500) return 25;
  if (v < 1000) return 50;
  return 100;
}

function fmtDecimal(n) {
  return String(Math.round(n * 100) / 100).replace('.', ',');
}

/** 1.5 → "1 ½", 0.25 → "¼", 3 → "3". */
function fmtFraction(n) {
  const whole = Math.floor(n + 1e-9);
  const f = Math.round((n - whole) * 4) / 4;
  const glyph = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[f];
  if (f >= 1) return String(whole + 1);
  if (!glyph) return String(whole);
  return whole ? `${whole} ${glyph}` : glyph;
}

/* ---------- Singular y plural de la primera palabra ---------- */

function keepCase(model, word) {
  return model[0] === model[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word;
}

function pluralize(w) {
  const lw = w.toLowerCase();
  let out;
  if (/[aeiouáéó]$/.test(lw)) out = `${lw}s`;
  else if (/ón$/.test(lw)) out = lw.replace(/ón$/, 'ones');
  else if (/án$/.test(lw)) out = lw.replace(/án$/, 'anes');
  else if (/z$/.test(lw)) out = lw.replace(/z$/, 'ces');
  else if (/s$/.test(lw)) out = lw; // ya está en plural o no cambia
  else out = `${lw}es`;
  return keepCase(w, out);
}

function singularize(w) {
  const lw = w.toLowerCase();
  let out;
  if (/ones$/.test(lw)) out = lw.replace(/ones$/, 'ón');
  else if (/anes$/.test(lw)) out = lw.replace(/anes$/, 'án');
  else if (/ces$/.test(lw)) out = lw.replace(/ces$/, 'z');
  else if (/[lnrdj]es$/.test(lw)) out = lw.slice(0, -2);
  else if (/s$/.test(lw)) out = lw.slice(0, -1);
  else out = lw;
  return keepCase(w, out);
}

/** Cambia la primera palabra de `text` a singular o plural. */
function inflectFirst(text, plural) {
  return text.replace(/^(\s*)([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+)/, (all, sp, w) => sp + (plural ? pluralize(w) : singularize(w)));
}

const isPlural = (n) => n > 1 + 1e-9;

/* ---------- Escalado ---------- */

/** Ajusta la cantidad del principio de la línea a las raciones elegidas. */
function scaleIngredient(line, factor) {
  if (!factor || Math.abs(factor - 1) < 1e-9) return line;
  const m = line.match(LEAD_RE);
  if (!m) return line;
  const q1 = parseNum(m[2]);
  const q2 = m[4] ? parseNum(m[4]) : null;
  if (!isFinite(q1) || (m[4] && !isFinite(q2))) return line;

  let rest = line.slice(m[0].length);
  const um = rest.match(UNIT_RE);
  const unit = um ? findUnit(um[2]) : null;
  let unitSep = '', unitWord = '';
  if (unit) {
    unitSep = um[1];
    unitWord = um[2];
    rest = rest.slice(um[0].length);
  }
  const precise = PRECISE_RE.test(norm(rest));

  /** Redondea un valor ya multiplicado y lo devuelve listo para escribir. */
  let outUnit = unitWord;
  const fmt = (v) => {
    if (unit && (unit.kind === 'mass' || unit.kind === 'vol')) {
      const base = roundTo(v * unit.factor, baseStep(v * unit.factor, precise));
      const big = unit.kind === 'mass' ? 'kg' : 'l';
      const small = unit.kind === 'mass' ? 'g' : 'ml';
      if (unit.factor === 0.001) return fmtDecimal(base * 1000); // mg
      if (unit.factor === 10 || unit.factor === 100) { // cl, dl: se quedan en su unidad
        return fmtDecimal(Math.round((base / unit.factor) * 10) / 10);
      }
      if (base >= 1000) {
        if (unit.factor !== 1000) outUnit = big;
        return fmtDecimal(base / 1000);
      }
      if (unit.factor === 1000) outUnit = small;
      return fmtDecimal(base);
    }
    let step;
    if (unit) step = unit.step === 1 ? 1 : precise ? 0.25 : unit.step;
    else step = WHOLE_RE.test(rest.trim()) ? 1 : 0.5;
    return fmtFraction(roundTo(v, step));
  };

  const t1 = fmt(q1 * factor);
  const t2 = m[4] ? fmt(q2 * factor) : null;

  // Singular / plural de la unidad (cucharada → cucharadas) o del ingrediente (huevo → huevos).
  if (!unit || unit.kind === 'measure') {
    const before = isPlural(q2 ?? q1);
    const after = isPlural(parseNum(t2 ?? t1) || 0);
    if (before !== after) {
      if (unit) unitWord = inflectFirst(unitWord, after), outUnit = unitWord;
      else rest = inflectFirst(rest, after);
    }
  }

  return m[1] + t1 + (m[4] ? m[3] + t2 : '') + (unit ? unitSep + outUnit : '') + rest;
}

/** Pone en negrita la cantidad (y su unidad) del principio del ingrediente. */
function ingredientHTML(text) {
  const m = text.match(LEAD_RE);
  if (!m) return esc(text);
  let len = m[0].length;
  const um = text.slice(len).match(UNIT_RE);
  if (um && findUnit(um[2])) len += um[0].length;
  return `<b>${esc(text.slice(0, len))}</b>${esc(text.slice(len))}`;
}
