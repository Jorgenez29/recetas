'use strict';

/* =========================================================
 * Icono de cada paso, según la tarea: horno, sartén, olla, fuego, rodillo, cuchillo…
 * Usa los pinceles de ingredientes.js (S, SC, P, L, C, E…).
 * Las reglas van por prioridad: «Mezcla y hornea 30 min» → horno; «en una sartén a fuego
 * lento» → sartén (la sartén va antes que el fuego). Las palabras, sin tildes; `\w*` admite
 * cualquier terminación («horn\w*» = horno, hornea, hornear…).
 * ========================================================= */

const STEP_TOOLS = [
  ['microondas', 'Microondas', 'microondas', () => `${GROUND}${S('M6 20c0-2 2-4 4-4h44c2 0 4 2 4 4v30c0 2-2 4-4 4H10c-2 0-4-2-4-4z', '#e9e6e0')}${P('M11 22h32v26H11z', '#3a4a58')}${P('M14 25h26v20H14z', '#5c7488')}${HI(19, 30, 3, 6, 20)}${P('M46 22h7v26h-7z', '#d4cfc6')}${C(49.5, 28, 2, '#8a8a8a')}${C(49.5, 35, 2, '#8a8a8a')}${P('M47.5 41h4v4h-4z', '#5aa83a')}`],
  ['freidora', 'Freidora de aire', 'freidora|air fryer|airfryer', () => `${GROUND}${S('M14 22c0-8 6-12 18-12s18 4 18 12v28c0 4-3 6-6 6H20c-3 0-6-2-6-6z', '#2f3135')}${P('M18 36h28v14c0 2-1 3-3 3H21c-2 0-3-1-3-3z', '#45484e')}${S('M26 40h12v4H26z', '#c9cdd2')}${C(32, 24, 5, '#45484e')}${C(32, 24, 3, '#f2a541')}${P('M22 15h20v2H22z', '#45484e')}`],
  ['olla-express', 'Olla exprés', 'olla express|olla expres|olla rapida|olla a presion|olla gm|olla programable|olla super rapida', () => `${GROUND}${S('M12 30h40v18c0 5-4 8-9 8H21c-5 0-9-3-9-8z', '#b9c2cc')}${S('M10 26c0-3 10-6 22-6s22 3 22 6v4H10z', '#8f9aa6')}${S('M46 24l12-4c2 0 2 3 0 4l-11 4z', '#2f3135')}${S('M29 13h6v8h-6z', '#e0473b')}${L('M26 10c-1-3 1-4 0-7M38 10c-1-3 1-4 0-7', '#c9b89a', 1.6, 0.7)}${HI(18, 40, 2, 6, 0)}`],
  ['robot', 'Robot de cocina', 'thermomix|robot de cocina|robot|procesador de alimentos|monsieur cuisine|mambo|picadora|vaso del robot|varoma', () => `${GROUND}${S('M14 44h36v10c0 2-1 3-3 3H17c-2 0-3-1-3-3z', '#e9e6e0')}${C(32, 50, 3, '#5aa83a')}${S('M20 14h24l-3 30H23z', '#dfe7ee')}${P('M22 30h20l-1.4 14H23.4z', '#f0b23a', 0.9)}${S('M18 10h28v5H18z', '#8f9aa6')}${L('M44 20c6 0 8 3 8 8s-2 8-8 8', '#8f9aa6', 3)}`],
  ['horno', 'Horno', 'horn\\w*|gratin\\w*|precalient\\w*|grill|al horno|bandeja de horno', () => `${GROUND}${S('M8 14c0-2 2-4 4-4h40c2 0 4 2 4 4v38c0 2-2 4-4 4H12c-2 0-4-2-4-4z', '#e2ddd5')}${P('M8 14c0-2 2-4 4-4h40c2 0 4 2 4 4v6H8z', '#c9c2b8')}${[16, 26, 38, 48].map((x) => C(x, 15, 2.2, '#5a5550')).join('')}${S('M14 25h36v24H14z', '#3a302a')}${P('M17 28h30v18H17z', '#f29a3a', 0.85)}${L('M17 41h30', '#c9c2b8', 1.2)}${P('M24 37c2-3 6-3 8 0 2-3 6-3 8 0v4H24z', '#d9a35a')}${L('M18 23h28', '#8a8278', 2)}`],
  ['batidora', 'Batidora', 'batidora(?! de varillas)|tritur\\w*|turmix|minipimer|licuadora|vaso batidor|pasapure|pasa\\w* por el chino|chino|pure', () => `${GROUND}<g transform="rotate(-18 32 32)">${S('M26 6h12c2 0 3 1 3 3v22c0 2-2 4-4 4h-8c-2 0-4-2-4-4V9c0-2 1-3 3-3z', '#e0473b')}${P('M30 10h4v6h-4z', '#fff', 0.7)}${S('M30 35h4v12h-4z', '#c9cdd2')}${S('M24 47h16l-2 7H26z', '#aeb6bf')}</g>`],
  ['congelador', 'Congelador', 'congel\\w*|abatidor', () => `${GROUND}${S('M14 8c0-2 2-4 4-4h28c2 0 4 2 4 4v46c0 2-2 4-4 4H18c-2 0-4-2-4-4z', '#cfe6f5')}${L('M32 18v24M21.6 24l20.8 12M42.4 24L21.6 36M32 18l-3 3M32 18l3 3M32 42l-3-3M32 42l3-3', '#4a90c8', 2.2)}${L('M44 12v6', '#8fb3cc', 2.4)}`],
  ['nevera', 'Nevera', 'nevera|frigorific\\w*|refriger\\w*|en frio|camara|al frio', () => `${GROUND}${S('M14 6c0-2 2-4 4-4h28c2 0 4 2 4 4v48c0 2-2 4-4 4H18c-2 0-4-2-4-4z', '#f2f4f6')}${P('M14 22h36v2H14z', '#c9d2da')}${L('M19 10v8M19 28v14', '#9aa6b2', 2.4)}${C(40, 14, 3, '#8fc4e8')}${P('M37 36l3-5 3 5z', '#8fc4e8')}${HI(44, 40, 1.6, 8, 0)}`],
  ['sarten', 'Sartén', 'sarten\\w*|saltea\\w*|saltear|sofri\\w*|sofreir|frie\\w*|freir|frei\\w*|frita\\w*|frito\\w*|fritura|rehog\\w*|poch\\w*|dora|doramos|dorar|dorad[oa]s?|dore|vuelta y vuelta|tortilla|marca\\w* la carne|crep\\w*|filloa', () => `${GROUND}${S('M38 38l18 12c2 1 1 4-1 3L36 42z', '#3a2a22')}${SC(26, 34, 18, '#2f3135')}${C(26, 34, 14, '#45484e')}${E(22, 30, 7, 5, '#fff', -30, 0.08)}${E(26, 35, 7, 5.5, '#fbfaf5')}${C(27, 35, 3.2, '#f5b31b')}`],
  ['wok', 'Wok', 'wok', () => `${GROUND}${S('M6 30h52c0 14-12 24-26 24S6 44 6 30z', '#2f3135')}${P('M10 30h44c-1 4-3 7-5 10H15c-2-3-4-6-5-10z', '#45484e')}${S('M2 28h8v4H2zM54 28h8v4h-8z', '#7a4a26')}${[[22, 32, '#e0473b'], [30, 30, '#5aa83a'], [38, 32, '#f2a541'], [27, 35, '#f4d23a']].map(([x, y, c]) => E(x, y, 4, 2, c, x * 7)).join('')}${L('M24 22c-2-4 2-6 0-10M34 20c-2-4 2-6 0-10', '#c9b89a', 1.8, 0.7)}`],
  ['plancha', 'Plancha y parrilla', 'plancha|parrilla|barbacoa|brasas?|a la brasa|grill\\w*', () => `${GROUND}${[18, 30, 42].map((x) => P(`M${x} 50c-4-4-4-8 0-12 0 4 4 4 4 0 4 4 4 8 0 12z`, '#f2a541')).join('')}${S('M8 24h48v8H8z', '#45484e')}${[14, 22, 30, 38, 46].map((x) => P(`M${x} 24h3v8h-3z`, '#2f3135')).join('')}${S('M16 14c4-3 10-3 14 0v8H16zM34 15c4-2 9-2 13 0v7H34z', '#b8303a')}${L('M18 18h10M36 18h9', '#7a1a22', 1.4)}`],
  ['olla', 'Olla y cazuela', 'olla|cazuela|puchero|cuec\\w*|cocer|coce\\w*|hierv\\w*|herv\\w*|guis\\w*|estof\\w*|escald\\w*|ebullicion|bano maria|caldo|cocid[oa]s?|sopa|arroz|paella', () => `${GROUND}${L('M24 16c-2-4 2-6 0-10M32 14c-2-4 2-6 0-10M40 16c-2-4 2-6 0-10', '#c9b89a', 1.8, 0.7)}${S('M12 26h40v22c0 5-4 8-9 8H21c-5 0-9-3-9-8z', '#d9442e')}${S('M10 22c0-2 10-4 22-4s22 2 22 4v4H10z', '#b8352a')}${S('M28 14h8v5h-8z', '#3a2a22')}${P('M6 30h6v5H6zM52 30h6v5h-6z', '#3a2a22')}${HI(18, 38, 2, 6, 0)}`],
  ['cazo', 'Cazo', 'cazo|cacito|caramel\\w*|almibar|calienta\\w* la leche|calentar la leche|infusion\\w*', () => `${GROUND}${S('M36 34l20-6c2-1 3 2 1 3l-20 7z', '#3a2a22')}${S('M8 28h30v16c0 5-4 9-9 9h-12c-5 0-9-4-9-9z', '#b9c2cc')}${E(23, 28, 15, 3.5, '#f2e6c8')}${HI(13, 38, 1.8, 5, 0)}${L('M20 20c-2-3 2-5 0-8M27 20c-2-3 2-5 0-8', '#c9b89a', 1.6, 0.7)}`],
  ['fuego', 'Fuego y vitrocerámica', 'fuego|vitro\\w*|induccion|placa|fogon\\w*|hornillo|cocin\\w*|calienta|calentar|calentamos|calentad[oa]', () => `${GROUND}${S('M6 40c0-2 2-4 4-4h44c2 0 4 2 4 4v12c0 2-2 4-4 4H10c-2 0-4-2-4-4z', '#2f3135')}<ellipse cx="22" cy="46" rx="10" ry="3.6" fill="none" stroke="#e8473a" stroke-width="2.2"/><ellipse cx="22" cy="46" rx="5" ry="1.8" fill="none" stroke="#f2a541" stroke-width="1.6"/><ellipse cx="44" cy="46" rx="7" ry="2.6" fill="none" stroke="#6a6d73" stroke-width="2"/>${S('M22 36c-7-3-9-10-5-16 1 4 3 5 5 5-1-6 2-11 7-14-1 6 2 9 5 12 3 3 3 9-2 13-3-1-5-2-6-4-1 2-2 3-4 4z', '#f2a541')}${P('M23 34c-3-2-4-6-2-9 1 2 2 3 3 3 0-3 1-5 4-7 0 3 1 5 3 7 1 2 1 5-2 6-1-1-2-2-3-3-1 1-2 2-3 3z', '#f4d23a')}`],
  ['rodillo', 'Rodillo', 'rodillo|estir\\w*|extiend\\w* la masa|extender la masa|lamina\\w* la masa|lamina de masa', () => `${GROUND}${S('M6 44c0-6 10-10 26-10s26 4 26 10-10 10-26 10S6 50 6 44z', '#f3dfb4')}<g transform="rotate(-15 32 30)">${S('M14 26h36v10H14z', '#d9a35a')}${S('M4 29h10v4H4zM50 29h10v4H50z', '#a86a3a')}${L('M16 29h32', '#f2c98a', 1.6)}</g>${DOTS([[14, 46], [48, 48], [40, 42]], '#fff', 1.2, 0.8)}`],
  ['molde', 'Molde', 'molde\\w*|flanera\\w*|engras\\w*|encamis\\w*|vierte\\w* en el molde|papel de horno', () => `${GROUND}${S('M8 30h48l-4 22c0 2-2 4-4 4H16c-2 0-4-2-4-4z', '#b9c2cc')}${[...Array(9)].map((_, i) => L(`M${12 + i * 5} 32l1 20`, '#8f9aa6', 1)).join('')}${E(32, 30, 24, 5, '#d9dee4')}${E(32, 30, 20, 3.4, '#f2d08a')}`],
  ['amasar', 'Amasar', 'amas\\w*|levar|leve|levad[oa]|fermente\\w*|ferment\\w*|bolea\\w*|bola\\w*|forma\\w* (una bola|bolas|el pan|los panes|panecillos)|bollo', () => `${GROUND}${S('M6 50h52v4H6z', '#c98d55')}${S('M12 46c0-12 9-20 20-20s20 8 20 20z', '#f2e2bc')}${L('M22 36c4 3 8 3 12 1M30 30c3 2 6 2 9 0', '#e0c690', 1.5)}${DOTS([[18, 24], [44, 22], [38, 18], [26, 20]], '#fff', 1.4, 0.9)}`],
  ['varillas', 'Batir con varillas', 'varillas|batidora de varillas|bate|batir|batimos|baten|batiendo|batid[oa]s?|bata|monta\\w*|a punto de nieve|emulsion\\w*|espum\\w*|blanquear los huevos|blanquee|airea\\w*', () => `${GROUND}${S('M10 38h44c0 10-10 18-22 18s-22-8-22-18z', '#ecdcc2')}${E(32, 38, 22, 5, '#f8e9a8')}<g transform="rotate(25 32 30)">${L('M32 40V20', '#8a6a3a', 3.4)}${S('M32 30c-7 0-9-8-9-14s4-10 9-10 9 4 9 10-2 14-9 14z', '#dfe4ea')}${P('M32 28c-5 0-6-6-6-12s2-8 6-8 6 2 6 8-1 12-6 12z', '#f6f8fa')}${L('M32 8v20M28 10c-2 5-2 12 1 17M36 10c2 5 2 12-1 17', '#aab4c0', 1.3)}</g>`],
  ['rallador', 'Rallador', 'rall\\w*|ralladura', () => `${GROUND}${S('M20 14l24 0 4 42H16z', '#c9cdd2')}${S('M26 6h12v8H26z', '#2f3135')}${[...Array(4)].map((_, r) => [0, 1, 2].map((k) => P(`M${22 + k * 7 + r * 0.5} ${22 + r * 8}h4l-1 2h-3z`, '#5a6068')).join('')).join('')}${HI(20, 34, 1.4, 10, 0)}`],
  ['cuchillo', 'Cortar y picar', 'cort\\w*|pica|picar|picamos|picad[oa]s?|picadit[oa]s?|trocea\\w*|trocear|filete\\w*|lamina\\w*|dados|juliana|brunoise|pela|pelar|pelamos|pelad[oa]s?|deshues\\w*|despin\\w*|desmenu\\w*|parte\\w*|partir|trinch\\w*|limpia\\w* (el|la|los|las)', () => `${GROUND}${S('M8 40c0-2 2-4 4-4h40c2 0 4 2 4 4v12c0 2-2 4-4 4H12c-2 0-4-2-4-4z', '#d9a35a')}${C(50, 42, 1.8, '#a8743a')}<g transform="rotate(-28 32 30)">${S('M8 28h30c4 0 8 2 10 6H8z', '#dfe4ea')}${L('M10 30h28', '#fff', 1.2, 0.8)}${S('M46 31h14c1 0 2 1 2 2s-1 2-2 2H46z', '#3a2a22')}</g>${[[18, 46, '#5aa83a'], [26, 47, '#e0473b'], [22, 49, '#f2a541']].map(([x, y, c]) => P(`M${x} ${y}h4v4h-4z`, c)).join('')}`],
  ['colador', 'Colar y escurrir', 'cuela|colar|colamos|colad[oa]s?|colador|escurr\\w*|tamiza|tamizar|tamizamos|tamiz|cernir|ciern\\w*|cernid[oa]', () => `${GROUND}${S('M8 26h38c0 12-8 20-19 20S8 38 8 26z', '#b9c2cc')}${[...Array(4)].map((_, r) => [...Array(6 - r)].map((__, k) => C(16 + r * 2.5 + k * 4.5, 30 + r * 4, 1, '#6a737d')).join('')).join('')}${S('M46 24l12-4c2 0 2 3 0 4l-12 4z', '#6a737d')}${L('M20 50l-1 4M27 50v5M34 50l1 4', '#5aaee8', 1.8)}`],
  ['mortero', 'Mortero', 'mortero|machac\\w*|maja\\w*|majado|aplast\\w*', () => `${GROUND}<g transform="rotate(25 40 24)">${S('M36 4c3 0 5 2 5 5l-1 26h-8L31 9c0-3 2-5 5-5z', '#b8844a')}</g>${S('M10 34h44c0 12-9 20-22 20S10 46 10 34z', '#c9a87a')}${E(32, 34, 22, 5, '#8a6a4a')}${S('M24 54h16v3H24z', '#a88a5a')}`],
  ['manga', 'Manga pastelera', 'manga\\w*|boquilla', () => `${GROUND}<g transform="rotate(30 32 32)">${S('M18 8h28l-10 40h-8z', '#f4f1ea')}${P('M18 8h28l-3 10H21z', '#e8a0b8')}${S('M28 48h8l-2 8h-4z', '#aab4c0')}</g>${S('M8 50c4-6 10-6 12 0 2-6 8-6 12 0', '#f8c8d4')}`],
  ['bol', 'Mezclar', 'bol|cuenco|mezcl\\w*|incorpor\\w*|integr\\w*|remuev\\w*|remov\\w*|remuev\\w*|anad\\w*|agreg\\w*|junt\\w*|envolv\\w*|alin\\w*|adere\\w*|marin\\w*|macer\\w*|sazon\\w*|salpiment\\w*|unta\\w*|pinta\\w*|reboz\\w*|empan\\w*|pasa\\w* por', () => `${GROUND}${L('M42 8L34 34', '#c98d55', 3)}${SE(43, 7, 3.5, 5.5, '#c98d55', 18)}${E(32, 36, 21, 5.5, '#c7ddb6')}${S('M11 36h42c0 11-9 20-21 20S11 47 11 36z', '#7aa86a')}${L('M24 34c4 2 10 2 16 0', '#a8c890', 1.4)}${P('M11 36h42c0 1.5-.2 3-.5 4.4H11.5c-.3-1.4-.5-2.9-.5-4.4z', '#fff', 0.25)}`],
  ['reposar', 'Reposar', 'repos\\w*|enfri\\w*|templ\\w*|atemper\\w*|esper\\w*|toda la noche|de un dia para otro|hora|horas|cubr\\w* con (un )?(film|pano|trapo)|film', () => `${GROUND}${S('M18 6h28v5H18zM18 51h28v5H18z', '#a86a3a')}${S('M21 11h22c0 10-8 13-8 20s8 10 8 20H21c0-10 8-13 8-20s-8-10-8-20z', '#e4f1f8')}${P('M24 15h16c-1 5-6 8-8 11-2-3-7-6-8-11z', '#f2c14a')}${P('M24 49c1-4 5-7 8-9 3 2 7 5 8 9z', '#f2c14a')}${L('M32 26v14', '#f2c14a', 1.2)}`],
  ['servir', 'Servir y emplatar', 'sirve\\w*|servir|servimos|emplat\\w*|decor\\w*|present\\w*|acompan\\w*|espolvore\\w*|a la mesa|disfrut\\w*|que aproveche|reparte\\w*|corona\\w*', () => `${GROUND}${L('M8 18v14M5 18v8c0 3 2 5 3 5s3-2 3-5v-8M8 32v20', '#9aa6b2', 2)}${L('M56 18c-4 2-4 14 0 16v18', '#9aa6b2', 2.2)}${SE(32, 40, 20, 14, '#fbfaf6')}${E(32, 40, 14, 9.5, '#efe9df')}${SE(28, 38, 5, 4, '#e0473b')}${SE(36, 41, 6, 3.5, '#5aa83a', 20)}${LEAF(31, 34, -40, '#4f9a35', 0.6)}`],
  ['lavar', 'Lavar y remojar', 'lav\\w*|remoj\\w*|desal\\w*|hidrat\\w*|enjuag\\w*|bajo el grifo|agua fria', () => `${GROUND}${S('M10 14h24c4 0 6 2 6 6v4h-8v-2H10z', '#b9c2cc')}${S('M14 10h6v4h-6z', '#8f9aa6')}${S('M36 30c4 6 6 9 6 12a6 6 0 0 1-12 0c0-3 2-6 6-12z', '#5aaee8')}${S('M12 46h40c0 6-9 10-20 10S12 52 12 46z', '#e4f1f8')}${E(32, 46, 20, 3, '#8fc8ec')}`],
];

const STEP_DEFAULT = ['cuchara', 'Cocinar', '', () => `${GROUND}<g transform="rotate(-35 32 32)">${S('M30 30h4v28h-4z', '#c98d55')}${SE(32, 18, 9, 13, '#d9a35a')}${E(32, 17, 6, 9, '#c98d55')}</g>`];

const wordsRe = (words) => new RegExp(`(?:^|[^a-z])(?:${words})(?![a-z])`);
const STEP_RULES = STEP_TOOLS.map(([key, , words]) => ({ key, re: wordsRe(words) }));
/** Si el paso nombra el recipiente, manda sobre el verbo: «sofríe en una olla» → olla. */
const STEP_VESSELS = [
  ['sarten', 'sarten\\w*'], ['wok', 'wok'], ['olla', 'olla|cazuela|puchero|cacerola|paellera'],
  ['cazo', 'cazo|cacito'], ['plancha', 'plancha|parrilla|barbacoa'],
].map(([key, words]) => ({ key, re: wordsRe(words) }));
const STEP_BY_KEY = new Map([...STEP_TOOLS, STEP_DEFAULT].map((t) => [t[0], t]));

/** La herramienta principal de un paso («Hornea 30 minutos» → horno). */
function stepToolKey(text) {
  const t = foldText(text);
  for (const rule of STEP_RULES) {
    if (rule.key === 'sarten') for (const v of STEP_VESSELS) if (v.re.test(t)) return v.key;
    if (rule.re.test(t)) return rule.key;
  }
  return STEP_DEFAULT[0];
}

const stepSvgCache = new Map();
function stepSVG(key) {
  if (!stepSvgCache.has(key)) {
    const t = STEP_BY_KEY.get(key) || STEP_DEFAULT;
    stepSvgCache.set(key, `<svg viewBox="0 0 64 64" aria-hidden="true">${t[3]()}</svg>`);
  }
  return stepSvgCache.get(key);
}

/** El icono del paso, listo para la página (con su número si se da). */
function stepIconHTML(text, n) {
  const key = stepToolKey(text);
  return `<span class="step-img" data-k="${key}" title="${STEP_BY_KEY.get(key)[1]}" aria-hidden="true">${stepSVG(key)}${n ? `<b class="step-badge">${n}</b>` : ''}</span>`;
}
