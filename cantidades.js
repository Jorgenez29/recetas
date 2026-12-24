'use strict';

/* =========================================================
 * Cantidad y unidad de cada ingrediente en el formulario.
 * En la receta se sigue guardando una línea de texto («200 g de harina», «3 huevos»,
 * «2 cucharadas de aceite», «Sal al gusto»), que es lo que entiende scale.js al cambiar
 * las raciones. Aquí se separa en tres partes para editarla y se vuelve a juntar.
 * ========================================================= */

/** [id, lo que se ve en el selector, singular, plural, palabras que la reconocen] */
const UNITS = [
  ['ud', 'ud', '', '', 'unidad|unidades|ud|uds|u'],
  ['g', 'g', 'g', 'g', 'g|gr|grs|gramo|gramos'],
  ['kg', 'kg', 'kg', 'kg', 'kg|kgs|kilo|kilos|kilogramo|kilogramos'],
  ['ml', 'ml', 'ml', 'ml', 'ml|mililitro|mililitros'],
  ['l', 'l', 'l', 'l', 'l|lt|litro|litros'],
  ['cda', 'cda', 'cucharada', 'cucharadas', 'cucharada|cucharadas|cda|cdas|cucharada sopera|cucharadas soperas'],
  ['cdta', 'cdta', 'cucharadita', 'cucharaditas', 'cucharadita|cucharaditas|cdta|cdtas|cucharadita de cafe|cucharaditas de cafe'],
  ['taza', 'taza', 'taza', 'tazas', 'taza|tazas'],
  ['vaso', 'vaso', 'vaso', 'vasos', 'vaso|vasos'],
  ['diente', 'diente', 'diente', 'dientes', 'diente|dientes'],
  ['pizca', 'pizca', 'pizca', 'pizcas', 'pizca|pizcas'],
  ['chorrito', 'chorrito', 'chorrito', 'chorritos', 'chorrito|chorritos|chorro|chorros'],
  ['hoja', 'hoja', 'hoja', 'hojas', 'hoja|hojas'],
  ['rama', 'rama', 'rama', 'ramas', 'rama|ramas|ramita|ramitas'],
  ['loncha', 'loncha', 'loncha', 'lonchas', 'loncha|lonchas|lonchita|lonchitas'],
  ['lata', 'lata', 'lata', 'latas', 'lata|latas'],
  ['sobre', 'sobre', 'sobre', 'sobres', 'sobre|sobres'],
  ['gusto', 'al gusto', '', '', ''],
];
const UNIT_BY_ID = new Map(UNITS.map((u) => [u[0], u]));
const UNIT_WORD = new Map(UNITS.flatMap((u) => u[4].split('|').filter(Boolean).map((w) => [w, u[0]])));
// Las de dos palabras primero, para que «cucharada sopera» gane a «cucharada».
const UNIT_WORDS_RE = new RegExp(`^(${[...UNIT_WORD.keys()].sort((a, b) => b.length - a.length).join('|')})\\.?(?=\\s|$)\\s*(?:de\\s+)?`, 'i');
const LEAD_QTY_RE = /^\s*((?:\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?\s?[½¼¾⅓⅔]?|[½¼¾⅓⅔])(?:\s*(?:-|–|a)\s*(?:\d+(?:[.,]\d+)?|[½¼¾⅓⅔]))?|un|una|medio|media)\s+/i;

/** Unidad que le va a cada ingrediente (huevos por unidades, harina en gramos…). */
const UNIT_FOR = {
  ud: 'huevo yema limon lima naranja mandarina pomelo manzana pera platano melocoton kiwi mango aguacate granada higo datil cebolla cebolla-morada cebolleta puerro pimiento-rojo pimiento-verde pimiento-amarillo guindilla calabacin pepino berenjena tomate zanahoria alcachofa lechuga col coliflor brocoli yogur salchicha pan baguette clavo hielo pepinillo',
  diente: 'ajo',
  cda: 'aceite aceite-girasol vinagre balsamico soja mayonesa ketchup mostaza miel mermelada nutella tabasco',
  cdta: 'canela comino curcuma pimenton ajo-polvo bicarbonato vainilla especias-dulces cardamomo oregano anis jengibre',
  gusto: 'sal sal-gruesa pimienta perejil nuez-moscada cebollino',
  hoja: 'laurel albahaca menta',
  rama: 'romero tomillo eneldo apio',
  sobre: 'levadura gelatina',
  g: 'fresa cereza uva arandano frambuesa frutos-rojos',
  pizca: 'azafran',
  ml: 'leche bebida-vegetal nata caldo agua vino-blanco vino-tinto jerez cerveza licor zumo cafe te',
  lata: 'conserva',
  loncha: 'jamon-york',
};
const UNIT_BY_KEY = new Map(Object.entries(UNIT_FOR).flatMap(([u, keys]) => keys.split(' ').map((k) => [k, u])));
const UNIT_BY_GROUP = { Frutas: 'ud', 'Hierbas y especias': 'cdta', 'Bebidas y caldos': 'ml' };

function defaultUnit(name) {
  const key = ingredientKey(name);
  if (UNIT_BY_KEY.has(key)) return UNIT_BY_KEY.get(key);
  if (key === ICON_DEFAULT) return 'ud';
  const group = ING_BY_KEY.get(key)?.[2];
  return UNIT_BY_GROUP[group] || 'g';
}

/** «2 cucharadas de aceite» → { qty: '2', unit: 'cda', name: 'aceite' }. Si no hay cantidad, unit es ''. */
function parseIngredientLine(line) {
  let rest = String(line || '').trim();
  if (/\s+al gusto\.?$/i.test(rest) && !LEAD_QTY_RE.test(rest)) {
    return { qty: '', unit: 'gusto', name: rest.replace(/\s+al gusto\.?$/i, '') };
  }
  const q = LEAD_QTY_RE.exec(rest);
  if (!q) return { qty: '', unit: '', name: rest };
  let qty = q[1];
  if (/^una?$/i.test(qty)) qty = '1';
  else if (/^medi[oa]$/i.test(qty)) qty = '½';
  rest = rest.slice(q[0].length);
  const u = UNIT_WORDS_RE.exec(rest);
  if (u && rest.length > u[0].length) {
    return { qty, unit: UNIT_WORD.get(foldText(u[1])) || UNIT_WORD.get(u[1].toLowerCase()), name: rest.slice(u[0].length) };
  }
  return { qty, unit: 'ud', name: rest };
}

/** 0,5 → ½ y 1.5 → 1½: así se lee mejor y scale.js lo entiende igual. */
function prettyQty(qty) {
  const s = String(qty || '').trim().replace(/\s+/g, ' ');
  const m = /^(\d+)?[.,](5|25|75)$/.exec(s);
  if (!m) return s;
  const frac = { 5: '½', 25: '¼', 75: '¾' }[m[2]];
  return m[1] && m[1] !== '0' ? `${m[1]}${frac}` : frac;
}

const lowerFirst = (s) => (/^[A-ZÁÉÍÓÚÑ][a-záéíóúüñ]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const upperFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Junta cantidad, unidad e ingrediente en la línea que se guarda. */
function composeIngredient({ qty, unit, name }) {
  name = String(name || '').trim();
  if (!name) return '';
  qty = prettyQty(qty);
  if (unit === 'gusto') return `${upperFirst(name)} al gusto`;
  if (!qty) return upperFirst(name);
  if (!unit || unit === 'ud') return `${qty} ${lowerFirst(name)}`;
  const [, , one, many] = UNIT_BY_ID.get(unit) || UNIT_BY_ID.get('ud');
  const n = parseFloat(qty.replace(',', '.').replace(/[½¼¾⅓⅔]/, (g) => ({ '½': '.5', '¼': '.25', '¾': '.75', '⅓': '.33', '⅔': '.66' })[g]));
  const single = /^[½¼¾⅓⅔]$/.test(qty) || (!/[-–a]/.test(qty) && n <= 1);
  return `${qty} ${single ? one : many} de ${lowerFirst(name)}`;
}

/** Opciones del selector de unidad. */
function unitOptionsHTML(selected) {
  return UNITS.map(([id, label]) => `<option value="${id}"${id === selected ? ' selected' : ''}>${label}</option>`).join('');
}

/** Menú de unidades: grupos, dibujito y nombre largo. */
const UNIT_GROUPS = [
  ['Peso', ['g', 'kg']],
  ['Líquidos', ['ml', 'l', 'vaso', 'taza', 'chorrito']],
  ['Cucharas', ['cda', 'cdta', 'pizca']],
  ['Piezas', ['ud', 'diente', 'hoja', 'rama', 'loncha', 'lata', 'sobre']],
  ['Sin medir', ['gusto']],
];
const UNIT_INFO = {
  g: ['⚖️', 'gramos'], kg: ['🛍️', 'kilos'],
  ml: ['💧', 'mililitros'], l: ['🫙', 'litros'], vaso: ['🥛', 'vasos'], taza: ['☕', 'tazas'], chorrito: ['🫗', 'chorrito'],
  cda: ['🥄', 'cucharadas'], cdta: ['🥄', 'cucharaditas'], pizca: ['🤏', 'pizca'],
  ud: ['🥚', 'unidades'], diente: ['🧄', 'dientes'], hoja: ['🍃', 'hojas'], rama: ['🌿', 'ramas'], loncha: ['🥓', 'lonchas'], lata: ['🥫', 'latas'], sobre: ['📦', 'sobres'],
  gusto: ['👌', 'sin cantidad'],
};
