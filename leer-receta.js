'use strict';

/* =========================================================
 * Leer una receta escrita: lo copiado de una foto con «Texto en vivo» del iPhone,
 * lo escaneado con «Escanear texto» o lo pegado de una web. Se reparte en título,
 * ingredientes, pasos, raciones, tiempo y notas para revisarlo antes de guardar.
 * ========================================================= */

const RT_HEADINGS = [
  ['ing', /^(ingredientes?|lo que (vas a )?necesitar?s?|necesitas|compra)\b/i],
  ['step', /^(preparaci[oó]n|elaboraci[oó]n|pasos?( a seguir)?|modo de (hacerlo|preparaci[oó]n|elaboraci[oó]n)|instrucciones|procedimiento|c[oó]mo (se hace|hacerl[oa]|prepararl[oa])|m[eé]todo)\b/i],
  ['notes', /^(notas?|trucos?|consejos?|sugerencias?|observaciones|variantes?)\b/i],
];
const RT_BULLET = /^\s*(?:[-–—•·*▪◦●○■□✓✔►▸➤]+|\(?[a-z]\)|o(?=\s+\d))\s*/i;
const RT_STEP_MARK = /^\s*(?:paso\s*)?(\d{1,2})\s*(?:[.)º°:-]|\s-)\s*|^\s*paso\s+\d{1,2}\s*/i;
const RT_QTY_START = /^\s*(?:\d|[½¼¾⅓⅔]|(?:un|una|unos|unas|medio|media|una pizca|un chorrito|un poco)\s)/i;
const RT_SERVINGS = /(?:^|\b)(?:raciones|porciones|comensales|personas|pax|para)\s*:?\s*(\d{1,2})\b|\b(\d{1,2})\s*(?:raciones|porciones|comensales|personas|pax)\b/i;
const RT_TIME_LABEL = /^(?:tiempo(?:\s+(?:total|de\s+preparaci[oó]n|de\s+elaboraci[oó]n))?|duraci[oó]n|listo en)\s*:?\s*/i;

/** «1 h 20 min», «45 minutos», «1 hora y media» → minutos. */
function rtMinutes(text) {
  const t = foldText(text);
  let min = 0;
  const h = /(\d+(?:[.,]\d+)?)\s*(?:h\b|horas?)/.exec(t);
  if (h) min += parseFloat(h[1].replace(',', '.')) * 60;
  if (/hora y media/.test(t)) min += 30;
  const m = /(\d+)\s*(?:m\b|min\b|mins\b|minutos?)/.exec(t);
  if (m) min += parseInt(m[1], 10);
  return Math.round(min);
}

/** Une las líneas que el escáner corta a la mitad («pa-» + «tatas», «200 g de harina de» + «trigo»). */
function rtJoinWrapped(lines, isNewItem) {
  const out = [];
  for (const line of lines) {
    const prev = out[out.length - 1];
    if (prev !== undefined && !isNewItem(line, prev)) {
      out[out.length - 1] = /[a-záéíóúñ]-$/i.test(prev) ? prev.slice(0, -1) + line : `${prev} ${line}`;
    } else out.push(line);
  }
  return out;
}

const rtIsHeading = (line) => {
  const clean = line.replace(/[:.\s]+$/, '').trim();
  if (clean.length > 40 || /^paso\s*\d/i.test(clean)) return null; // «Paso 1:» es un paso, no el apartado
  for (const [kind, re] of RT_HEADINGS) if (re.test(clean) && clean.split(/\s+/).length <= 5) return kind;
  return null;
};

/** Sub-apartado dentro de los ingredientes («Para la masa:»). */
const rtIsSubheading = (line) => /^para (el|la|los|las)\b.{0,30}:?$/i.test(line) || (/:$/.test(line) && line.length < 35 && !RT_QTY_START.test(line));

/** ¿Parece un ingrediente? («200 g de harina», «Sal», «- 2 huevos»). */
const rtLooksIngredient = (line) => RT_BULLET.test(line) || RT_QTY_START.test(line) || (line.length <= 38 && !/[.!?]$/.test(line) && line.split(/\s+/).length <= 6);
/** ¿Parece un paso? (numerado, largo o una frase terminada en punto). */
const rtLooksStep = (line) => RT_STEP_MARK.test(line) && !RT_QTY_START.test(line.replace(RT_STEP_MARK, '')) || line.length > 60 || /[.!]$/.test(line) && line.split(/\s+/).length > 5;

function parseRecipeText(text) {
  const raw = String(text || '').replace(/\r/g, '').replace(/\u00a0/g, ' ').split('\n').map((l) => l.replace(/\s+/g, ' ').trim());
  const res = { title: '', ingredients: [], steps: [], servings: 0, time: 0, notes: '' };
  const parts = { top: [], ing: [], step: [], notes: [] };
  let section = 'top';
  let blank = false;
  let headings = 0;

  for (let line of raw) {
    if (!line) { blank = true; continue; }
    const kind = rtIsHeading(line.split(':')[0]);
    if (kind && (line.length < 40 || /:/.test(line))) {
      section = kind;
      headings++;
      const sv = RT_SERVINGS.exec(foldText(line));
      if (sv && !res.servings) res.servings = parseInt(sv[1] || sv[2], 10);
      const rest = line.includes(':') ? line.slice(line.indexOf(':') + 1).trim() : '';
      blank = false;
      if (!rest) continue;
      line = rest;
    }
    // Raciones y tiempo, sueltos en su propia línea («Para 4 personas», «Tiempo: 45 min»).
    if (line.length < 45) {
      const s = RT_SERVINGS.exec(foldText(line));
      if (s && !res.servings && !RT_QTY_START.test(line.replace(/^para\s+/i, 'x '))) { res.servings = parseInt(s[1] || s[2], 10); blank = false; continue; }
      if (RT_TIME_LABEL.test(foldText(line)) && rtMinutes(line)) { res.time = rtMinutes(line); blank = false; continue; }
    }
    parts[section].push({ line, blank });
    blank = false;
  }

  let top = parts.top;
  // Sin títulos de apartado: se distingue cada línea por su forma.
  if (!headings || (!parts.ing.length && !parts.step.length)) {
    const lines = top.slice();
    top = [];
    if (lines.length && !RT_QTY_START.test(lines[0].line) && !RT_BULLET.test(lines[0].line) && !rtLooksStep(lines[0].line)) top.push(lines.shift());
    const firstStep = lines.findIndex((x) => rtLooksStep(x.line) && !(RT_BULLET.test(x.line) && x.line.length < 50));
    const ingPart = firstStep < 0 ? lines : lines.slice(0, firstStep);
    const stepPart = firstStep < 0 ? [] : lines.slice(firstStep);
    for (const x of ingPart) (rtLooksIngredient(x.line) ? parts.ing : top).push(x);
    parts.step.push(...stepPart);
  }

  // Recetas sin título de «Preparación»: los pasos empiezan en la primera frase larga tras los ingredientes,
  // o en el primer párrafo sin guion si los ingredientes lo llevaban.
  if (parts.ing.length && !parts.step.length) {
    const dashed = parts.ing.length > 2 && RT_BULLET.test(parts.ing[0].line) && RT_BULLET.test(parts.ing[1].line);
    const i = parts.ing.findIndex((x, k) => k && !RT_BULLET.test(x.line) && !RT_QTY_START.test(x.line) && !rtIsSubheading(x.line)
      && (rtLooksStep(x.line) || /[a-záéíóúñ]{3}[.!] [A-ZÁÉÍÓÚÑ]/.test(x.line) || (dashed && x.blank)));
    if (i > 0) parts.step = parts.ing.splice(i);
  }

  // Título: la primera línea de arriba; lo demás de arriba (una descripción) va a las notas.
  if (top.length) {
    res.title = top[0].line.replace(/^\d{1,3}\s*[.)º-]+\s*(?=\D)/, '').replace(/^receta( de)?:?\s*/i, '').replace(/[.:]$/, '').trim();
    if (res.title === res.title.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{3}/.test(res.title)) res.title = res.title.charAt(0) + res.title.slice(1).toLowerCase();
  }
  const extra = top.slice(1).map((x) => x.line);

  // Ingredientes: sin viñetas, uniendo las líneas cortadas.
  const ingLines = parts.ing.map((x) => x.line.replace(RT_BULLET, '').trim()).filter(Boolean);
  // Solo se une si la anterior se queda a medias («…harina de» + «trigo», «…, » o «pa-»).
  res.ingredients = rtJoinWrapped(ingLines, (line, prev) =>
    !(/(?:\b(?:de|del|con|y|e|o|u|en|a|al|para|sin|la|el|los|las|muy|bien)|[,-])$/i.test(prev)) || RT_QTY_START.test(line) || rtIsSubheading(line))
    .map((l) => l.replace(/[.;,]$/, '').trim())
    .filter((l) => l && !/^(ingredientes?)$/i.test(l));

  // Pasos: numerados, por párrafos o, si va todo seguido, frase a frase.
  const stepItems = parts.step.map((x) => ({ ...x, line: x.line.replace(RT_BULLET, '').trim() })).filter((x) => x.line);
  const numbered = stepItems.filter((x) => RT_STEP_MARK.test(x.line)).length >= 2;
  const paragraphs = stepItems.some((x, i) => i && x.blank);
  let steps;
  if (numbered) {
    steps = rtJoinWrapped(stepItems.map((x) => x.line), (line) => RT_STEP_MARK.test(line));
  } else if (paragraphs) {
    steps = [];
    stepItems.forEach((x, i) => { if (!i || x.blank) steps.push(x.line); else steps[steps.length - 1] = /[a-záéíóúñ]-$/i.test(steps[steps.length - 1]) ? steps[steps.length - 1].slice(0, -1) + x.line : `${steps[steps.length - 1]} ${x.line}`; });
  } else {
    const all = rtJoinWrapped(stepItems.map((x) => x.line), () => false)[0] || '';
    steps = [];
    for (const s of all.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ¡¿])/)) {
      if (steps.length && s.length < 25) steps[steps.length - 1] += ` ${s}`;
      else steps.push(s);
    }
  }
  res.steps = steps.map((s) => s.replace(RT_STEP_MARK, '').trim()).filter((s) => s.length > 1);

  res.notes = [...extra, ...rtJoinWrapped(parts.notes.map((x) => x.line), (line, prev) => /[.!?:]$/.test(prev))].join('\n').trim();
  return res;
}
