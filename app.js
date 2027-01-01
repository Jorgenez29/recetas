'use strict';

const APP_VERSION = '23';
/** El nombre del recetario (y, si se quiere, una línea más pequeña debajo). */
const APP_NAME = 'As nosas recetas';
const APP_SUB = ''; // el mismo número que CACHE en sw.js

/* =========================================================
 * Estado
 * ========================================================= */

const app = {
  recipes: [],
  query: '',
  category: 'Todas',
  checked: new Map(), // id → ingredientes marcados (Set)
  servings: new Map(), // id → raciones elegidas en la ficha
};

const $app = document.getElementById('app');
const $pages = document.getElementById('pages');
const getRecipe = (id) => app.recipes.find((r) => r.id === id);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function persist() {
  if (saveRecipes(app.recipes)) { Sync.push(app.recipes); return true; }
  toast('No se ha podido guardar');
  return false;
}

/* =========================================================
 * Utilidades
 * ========================================================= */

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtTime(min) {
  if (!min) return '';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function fmtDuration(sec) {
  if (sec < 60) return `${sec} s`;
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function fmtClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(r).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

const normalize = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function greeting() {
  const h = new Date().getHours();
  if (h < 6) return ['🌙', 'Buenas noches, ¿algo rápido para picar?'];
  if (h < 12) return ['☀️', 'Buenos días, ¿qué desayunamos hoy?'];
  if (h < 16) return ['🍽️', 'Buenas tardes, ¿qué cocinamos hoy?'];
  if (h < 21) return ['🫖', 'Buenas tardes, ¿qué preparamos para cenar?'];
  return ['🌙', 'Buenas noches, ¿qué preparamos para cenar?'];
}

/** Emojis de comida que flotan en la cabecera (solo decoración). */
const FLOATERS = ['🍅', '🥕', '🌿', '🧄', '🍋', '🫑', '🧅', '🥖'];
function floatersHTML() {
  const pick = FLOATERS.slice().sort(() => Math.random() - 0.5).slice(0, 5);
  return `<div class="floaters" aria-hidden="true">${pick.map((e, i) => `<span class="fl fl${i + 1}">${e}</span>`).join('')}</div>`;
}

/** Vapor que sale del plato cuando no hay foto (solo decoración). */
const STEAM = '<span class="steam" aria-hidden="true"><i></i><i></i><i></i></span>';

function todayLabel() {
  const s = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// scaleIngredient() e ingredientHTML() están en scale.js.

/** Tiempos que aparecen en un paso ("20 minutos", "35–40 minutos", "1 hora"), en segundos. */
function findTimers(text) {
  const re = /(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|a)\s*(\d+(?:[.,]\d+)?))?\s*(horas?|minutos?|segundos?|min|seg|h|s)\b/gi;
  const unit = { h: 3600, m: 60, s: 1 };
  const out = [];
  for (const m of text.matchAll(re)) {
    const v = Math.max(parseFloat(m[1].replace(',', '.')), m[2] ? parseFloat(m[2].replace(',', '.')) : 0);
    const u = m[3].toLowerCase();
    const k = u.startsWith('h') ? 'h' : u.startsWith('m') ? 'm' : 's';
    const sec = Math.round(v * unit[k]);
    if (sec >= 10 && sec <= 86400 && !out.includes(sec)) out.push(sec);
  }
  return out;
}

function catColors(r) {
  const [a, b] = CAT_COLORS[r.category] || CAT_COLORS.Otro;
  return `--c1:${a};--c2:${b}`;
}

/** La foto de la receta o, si no tiene, su icono sobre el degradado de la categoría. */
function mediaHTML(r, emojiClass) {
  const url = r.hasPhoto && photoURLs.get(r.id);
  return url
    ? `<img src="${url}" alt="" decoding="async">`
    : `<span class="${emojiClass}" aria-hidden="true">${esc(r.emoji)}</span>${emojiClass === 'card-emoji' ? '' : STEAM}`;
}

/* ---------- Iconos (trazo, estilo SF Symbols) ---------- */

const svg = (d, extra = '') => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" ${extra}>${d}</svg>`;
const ICON = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>'),
  heart: svg('<path d="M12 20s-7-4.4-8.9-8.8C1.7 7.8 3.9 4.5 7.3 4.5c1.9 0 3.4 1 4.7 2.7 1.3-1.7 2.8-2.7 4.7-2.7 3.4 0 5.6 3.3 4.2 6.7C19 15.6 12 20 12 20z"/>'),
  heartFill: svg('<path d="M12 20s-7-4.4-8.9-8.8C1.7 7.8 3.9 4.5 7.3 4.5c1.9 0 3.4 1 4.7 2.7 1.3-1.7 2.8-2.7 4.7-2.7 3.4 0 5.6 3.3 4.2 6.7C19 15.6 12 20 12 20z" fill="currentColor"/>', 'data-fill'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  book: svg('<path d="M5 4.5h10.5A3.5 3.5 0 0 1 19 8v11.5H8.5A3.5 3.5 0 0 1 5 16z"/><path d="M5 16a3.5 3.5 0 0 1 3.5-3.5H19"/>'),
  fridge: svg('<rect x="5.5" y="2.8" width="13" height="18.4" rx="2.8"/><path d="M5.5 9.6h13M9 5.6v1.6M9 12.6v3.2"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>'),
  dice: svg('<rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="9" cy="9" r="1" fill="currentColor"/><circle cx="15" cy="15" r="1" fill="currentColor"/><circle cx="15" cy="9" r="1" fill="currentColor"/><circle cx="9" cy="15" r="1" fill="currentColor"/>'),
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  users: svg('<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8"/><path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.6c1.6.6 2.6 2.1 3 4.4"/>'),
  flame: svg('<path d="M12 21c3.6 0 6-2.5 6-5.8 0-3.7-3-5.6-4-9.2-2.6 1.7-3.5 4.2-3.3 6.2C9.6 11.6 9 10.4 9 9c-2 1.6-3 3.8-3 6.2C6 18.5 8.4 21 12 21z"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  camera: svg('<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.5" r="3.5"/>'),
  trash: svg('<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>'),
  upload: svg('<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5"/><path d="M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14"/>'),
  download: svg('<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14"/>'),
  timer: svg('<circle cx="12" cy="13.5" r="7"/><path d="M12 13.5V10M10 3h4M18.5 7l1.2-1.2"/>'),
  play: svg('<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>'),
  share: svg('<path d="M12 15V4M8 7.5L12 4l4 3.5"/><path d="M8 10.5H6.5A1.5 1.5 0 0 0 5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5H16"/>'),
  sparkles: svg('<path d="M12 3.5l1.8 4.7 4.7 1.8-4.7 1.8L12 16.5l-1.8-4.7L5.5 10l4.7-1.8z"/><path d="M18.5 15.5l.8 2 2 .7-2 .8-.8 2-.7-2-2-.8 2-.7z"/>'),
  chevron: svg('<path d="M9 5l7 7-7 7"/>'),
};

/* ---------- Avisos ---------- */

let toastEl = null;
function toast(msg) {
  if (toastEl) toastEl.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = msg;
  $app.append(t);
  toastEl = t;
  animate(t, [{ transform: 'translate(-50%, -140%)', opacity: 0 }, { transform: 'translate(-50%, 0)', opacity: 1 }], { duration: 420 });
  setTimeout(() => {
    animate(t, [{ transform: 'translate(-50%, 0)', opacity: 1 }, { transform: 'translate(-50%, -140%)', opacity: 0 }], { duration: 320, fill: 'forwards' })
      .then(() => { t.remove(); if (toastEl === t) toastEl = null; });
  }, 2200);
}

/** Pregunta con dos botones, al estilo de las alertas de iOS. Devuelve true si se acepta. */
function ask({ title, message = '', ok = 'Aceptar', cancel = 'Cancelar', danger = false, input = null }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'alert-wrap';
    wrap.innerHTML = `
      <div class="alert" role="alertdialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="alert-text"><strong>${esc(title)}</strong>${message ? `<p>${esc(message)}</p>` : ''}${input ? `<input class="alert-input" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${esc(input.placeholder || '')}">` : ''}</div>
        <div class="alert-btns">
          <button type="button" data-v="0">${esc(cancel)}</button>
          <button type="button" data-v="1" class="${danger ? 'danger' : 'strong'}">${esc(ok)}</button>
        </div>
      </div>`;
    $app.append(wrap);
    animate(wrap, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    animate(wrap.firstElementChild, [{ transform: 'scale(1.12)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320 });
    const close = (v) => {
      document.removeEventListener('keydown', onKey, true);
      animate(wrap, [{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards', easing: 'ease-in' }).then(() => wrap.remove());
      const field = wrap.querySelector('.alert-input');
      resolve(field ? (v ? field.value.trim() : false) : v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(false); }
      if (e.key === 'Enter') { e.stopPropagation(); close(true); }
    };
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) close(b.dataset.v === '1');
    });
    (wrap.querySelector('.alert-input') || wrap.querySelector('[data-v="1"]')).focus({ preventScroll: true });
  });
}

/* =========================================================
 * Navegación: una pila de pantallas, como en iOS.
 *   #/  #/fav  #/ajustes        → pestañas (pantalla base)
 *   #/r/ID                      → ficha (entra desde la derecha)
 *   #/edit/ID   #/new           → formulario (hoja que sube)
 * ========================================================= */

const nav = {
  stack: [], // [{ route, el, kind, refresh?, destroy?, cancel? }]
  pushes: 0, // entradas del historial creadas por la app que aún se pueden deshacer con «atrás»
  silent: false, // la próxima navegación sin animación (tras deslizar para volver)
  replacing: false,
};

const BASES = ['home', 'fav', 'nevera', 'ajustes'];

function parseHash() {
  const p = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (p[0] === 'r' && p[1]) return { name: 'r', id: p[1] };
  if (p[0] === 'edit' && p[1]) return { name: 'edit', id: p[1] };
  if (p[0] === 'new') return { name: 'new' };
  if (p[0] === 'fav') return { name: 'fav' };
  if (p[0] === 'ajustes') return { name: 'ajustes' };
  if (p[0] === 'nevera') return { name: 'nevera' };
  if (p[0] === 'despensa') return { name: 'despensa' };
  return { name: 'home' };
}

function hashOf(route) {
  switch (route.name) {
    case 'r': return `#/r/${encodeURIComponent(route.id)}`;
    case 'edit': return `#/edit/${encodeURIComponent(route.id)}`;
    case 'new': return '#/new';
    case 'fav': return '#/fav';
    case 'ajustes': return '#/ajustes';
    case 'nevera': return '#/nevera';
    case 'despensa': return '#/despensa';
    default: return '#/';
  }
}

/** Qué pantallas tienen que estar apiladas para mostrar una ruta. */
function wantedStack(route) {
  if (BASES.includes(route.name)) return [route];
  const base = { name: nav.stack[0]?.route.name || 'home' };
  if (route.name === 'r') return [base, route];
  if (route.name === 'despensa') return [{ name: 'ajustes' }, route];
  if (route.name === 'edit') return [base, { name: 'r', id: route.id }, route];
  return [base, route]; // new
}

const sameRoute = (a, b) => a.name === b.name && (a.id || '') === (b.id || '');

function go(hash) {
  if (location.hash === hash) return;
  nav.pushes++;
  location.hash = hash;
}

function replaceRoute(hash) {
  nav.replacing = true;
  location.replace(hash);
}

/** Vuelve a la pantalla de debajo (o a la de un nivel concreto). */
function back(level = nav.stack.length - 2) {
  const n = nav.stack.length - 1 - Math.max(0, level);
  if (n <= 0) return;
  if (nav.pushes >= n) history.go(-n);
  else replaceRoute(hashOf(nav.stack[Math.max(0, level)].route));
}

function onRoute() {
  const route = parseHash();
  if ((route.name === 'r' || route.name === 'edit') && !getRecipe(route.id)) { replaceRoute('#/'); return; }

  const want = wantedStack(route);
  const old = nav.stack;
  let k = 0;
  while (k < old.length && k < want.length && sameRoute(old[k].route, want[k])) k++;
  if (k === old.length && k === want.length) return;

  const silent = nav.silent || !old.length;
  nav.silent = false;
  if (!nav.replacing && want.length < old.length) nav.pushes = Math.max(0, nav.pushes - (old.length - want.length));
  nav.replacing = false;

  const removed = old.slice(k);
  const added = want.slice(k).map(createPage);
  nav.stack = old.slice(0, k).concat(added);

  added.forEach((p) => $pages.append(p.el));
  nav.stack.forEach((p, i) => { p.el.style.zIndex = String(i === 0 ? 1 : 10 + i); });
  const top = nav.stack[nav.stack.length - 1];
  nav.stack.forEach((p) => { p.el.inert = p !== top; });
  removed.forEach((p) => { p.el.inert = true; });

  // La pantalla que vuelve a verse puede tener datos viejos (p. ej. tras editar).
  if (removed.length && !added.length) top.refresh?.();

  const finish = () => {
    removed.forEach((p) => { p.destroy?.(); p.el.remove(); });
    syncBehind();
  };

  if (silent) { finish(); return; }

  const topRemoved = removed[removed.length - 1];
  const topAdded = added[added.length - 1];
  const under = (list, page) => list[list.indexOf(page) - 1];

  if (k === 0) {
    // Cambio de pestaña: lo nuevo aparece encima con un fundido.
    removed.forEach((p) => { p.el.style.zIndex = '0'; });
    Promise.all(added.map((p) => Transitions.fade(p.el))).then(finish);
  } else if (topRemoved) {
    // Algo se cierra: lo intermedio desaparece al momento y lo de arriba se anima.
    removed.forEach((p) => { p.el.style.zIndex = '100'; });
    removed.slice(0, -1).forEach((p) => { p.destroy?.(); p.el.remove(); });
    const below = nav.stack[nav.stack.length - 1];
    const t = topRemoved.kind === 'sheet'
      ? Transitions.sheetOut(topRemoved.el, nav.stack[k - 1]?.el)
      : Transitions.pop(topRemoved.el, below.el);
    t.then(() => { topRemoved.destroy?.(); topRemoved.el.remove(); syncBehind(); });
  } else if (topAdded) {
    const u = under(nav.stack, topAdded)?.el;
    const t = topAdded.kind === 'sheet' ? Transitions.sheetIn(topAdded.el, u) : Transitions.push(topAdded.el, u);
    t.then(finish);
  }
  top.entered?.();
}

/** La pantalla que queda debajo de una hoja se ve encogida. */
function syncBehind() {
  nav.stack.forEach((p, i) => p.el.classList.toggle('behind', nav.stack[i + 1]?.kind === 'sheet'));
}

/* ---------- Fondo animado de las pantallas ---------- */

const BG_EMOJI = ['🍅', '🥕', '🧄', '🧅', '🥔', '🌽', '🥦', '🍋', '🍆', '🫑', '🥒', '🥬', '🍄', '🧀', '🥚', '🍞', '🥖', '🫒', '🍓', '🍒', '🍇', '🍊', '🍎', '🍐', '🥑', '🫐', '🥜', '🌰', '🍯', '🧈', '🥛', '🐟', '🦐', '🍗', '🫘', '🍝', '🌿', '🥥', '🍌', '🌶️', '🍉', '🥐'];
const BG_COUNT = 44;
let bgTemplate = null;

/** Capa con manchas de color y unos 40 ingredientes que suben despacio (siempre la misma, repartida). */
function kitchenBackdrop() {
  if (!bgTemplate) {
    let seed = 11;
    const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const order = [...BG_EMOJI].sort(() => rnd() - .5);
    let html = '<div class="bg-blob b1"></div><div class="bg-blob b2"></div><div class="bg-blob b3"></div>';
    for (let i = 0; i < BG_COUNT; i++) {
      const dur = 24 + rnd() * 26;
      // Columnas repartidas por todo el ancho y momentos repartidos por todo el recorrido: la pantalla siempre está llena.
      const left = ((i * 61) % 100) * 0.94 + rnd() * 4 - 4;
      html += `<span class="bg-e" style="left:${left.toFixed(1)}%;font-size:${(17 + rnd() * 19).toFixed(0)}px;--dur:${dur.toFixed(1)}s;--delay:${(-((i / BG_COUNT) * dur + rnd() * 3)).toFixed(1)}s;--dx:${(rnd() * 50 - 25).toFixed(0)}px;--rot:${(rnd() * 70 - 35).toFixed(0)}deg;--op:${(0.2 + rnd() * 0.17).toFixed(2)}">${order[i % order.length]}</span>`;
    }
    bgTemplate = document.createElement('div');
    bgTemplate.className = 'bg-anim';
    bgTemplate.setAttribute('aria-hidden', 'true');
    bgTemplate.innerHTML = html;
  }
  return bgTemplate.cloneNode(true);
}

/** Pone el fondo animado detrás del contenido y lo recoloca si la pantalla se vuelve a pintar entera. */
function keepBackdrop(host) {
  const bg = kitchenBackdrop();
  host.prepend(bg);
  new MutationObserver(() => { if (bg.parentNode !== host) host.prepend(bg); }).observe(host, { childList: true });
}

function createPage(route) {
  const el = document.createElement('section');
  el.className = `page page-${route.name}`;
  const kind = route.name === 'r' || route.name === 'despensa' ? 'push' : route.name === 'edit' || route.name === 'new' ? 'sheet' : 'base';
  const page = { route, el, kind };
  if (kind === 'sheet') el.classList.add('sheet');
  ({ home: HomePage, fav: HomePage, ajustes: SettingsPage, nevera: FridgePage, despensa: PantryPage, r: DetailPage, edit: FormPage, new: FormPage })[route.name](page);
  keepBackdrop(el);
  if (kind === 'push' && (standalone || !isIOS)) {
    enableSwipeBack(el, () => nav.stack[nav.stack.indexOf(page) - 1]?.el, () => { nav.silent = true; back(); });
  }
  return page;
}

/* ---------- Barra de pestañas ---------- */

const TABS = [
  ['home', '#/', 'book', 'Recetas'],
  ['fav', '#/fav', 'heart', 'Favoritas'],
  ['nevera', '#/nevera', 'fridge', 'Mi nevera'],
  ['ajustes', '#/ajustes', 'gear', 'Ajustes'],
];
let lastTab = -1;

/** La barra de cada pantalla: al cambiar de pestaña, la burbuja viaja desde la anterior y el icono se anima. */
function tabBarHTML(active) {
  const to = Math.max(0, TABS.findIndex(([k]) => k === active));
  const from = lastTab < 0 ? to : lastTab;
  lastTab = to;
  const moved = from !== to;
  const tabs = TABS.map(([key, hash, icon, label], i) => {
    const on = i === to;
    const ico = on && key === 'fav' ? ICON.heartFill : ICON[icon];
    return `<button type="button" class="tab tab-${key} ${on ? 'on' : ''} ${on && moved ? 'arrive' : ''}" data-tab="${hash}" ${on ? 'aria-current="page"' : ''}>
      <span class="tab-ico">${ico}</span><span>${label}</span></button>`;
  }).join('');
  return `<nav class="tabbar ${moved ? 'moved' : ''}" aria-label="Secciones" style="--n:${TABS.length};--from:${from};--to:${to}">
    <span class="tab-pill" aria-hidden="true"></span>${tabs}
  </nav>`;
}

$app.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]');
  if (!tab) return;
  const page = tab.closest('.page');
  if (tab.classList.contains('on')) {
    animate(tab.querySelector('.tab-ico'), [{ transform: 'none' }, { transform: 'translateY(-5px) scale(1.12)' }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.3,1.6,.5,1)' });
    page?.querySelector('.scroller')?.scrollTo({ top: 0, behavior: motionOk() ? 'smooth' : 'auto' });
    return;
  }
  haptic();
  replaceRoute(tab.dataset.tab);
});

/* =========================================================
 * Portada y favoritas
 * ========================================================= */


/* ---------- Receta al azar: por categorías o entre las que elijas ---------- */

const RANDOM_KEY = 'recetas-azar';

function randomSheet(onlyFav) {
  let st;
  try { st = JSON.parse(localStorage.getItem(RANDOM_KEY)) || {}; } catch { st = {}; }
  st = { mode: st.mode === 'pick' ? 'pick' : 'cat', cats: Array.isArray(st.cats) ? st.cats.filter((c) => CATEGORIES.includes(c)) : [], ids: Array.isArray(st.ids) ? st.ids : [] };
  const base = () => app.recipes.filter((r) => !onlyFav || r.favorite);
  st.ids = st.ids.filter((id) => base().some((r) => r.id === id));
  const save = () => localStorage.setItem(RANDOM_KEY, JSON.stringify(st));
  const pool = () => (st.mode === 'pick'
    ? base().filter((r) => st.ids.includes(r.id))
    : base().filter((r) => !st.cats.length || r.categories.some((c) => st.cats.includes(c))));
  const count = (c) => base().filter((r) => r.categories.includes(c)).length;

  const { sheet, close } = bottomSheet(`
    <div class="um-head"><span>🎲 ¿Qué cocinamos hoy?</span></div>
    <div class="rnd-mode" role="tablist">
      <button type="button" role="tab" data-mode="cat">Por categoría</button>
      <button type="button" role="tab" data-mode="pick">Elijo yo cuáles</button>
    </div>
    <div class="rnd-pane" data-pane="cat">
      <p class="rnd-hint">Sortea entre todas o solo entre las categorías que marques.</p>
      <div class="cat-row">
        <button type="button" class="chip" data-rcat=""><span class="chip-e">✨</span>Todas</button>
        ${CATEGORIES.map((c) => `<button type="button" class="chip ${count(c) ? '' : 'none'}" data-rcat="${c}"><span class="chip-e">${CAT_EMOJI[c]}</span>${c} <small>${count(c)}</small></button>`).join('')}
      </div>
    </div>
    <div class="rnd-pane" data-pane="pick">
      <p class="rnd-hint">Marca las recetas que entran en el sorteo.</p>
      <label class="rnd-search">
        ${ICON.search}
        <input type="search" placeholder="Buscar receta o ingrediente" autocomplete="off" enterkeyhint="search">
      </label>
      <div class="rnd-filter">
        <button type="button" class="chip on solid" data-fcat="">Todas</button>
        ${CATEGORIES.filter(count).map((c) => `<button type="button" class="chip" data-fcat="${c}"><span class="chip-e">${CAT_EMOJI[c]}</span>${c}</button>`).join('')}
      </div>
      <div class="rnd-bulk">
        <span class="rnd-count"></span>
        <button type="button" data-bulk="all">Marcar las que se ven</button>
        <button type="button" data-bulk="none">Quitar todas</button>
      </div>
      <div class="rnd-list">${base().map((r) => `
        <button type="button" class="rnd-item" data-rid="${esc(r.id)}">
          <span class="rnd-thumb" style="${catColors(r)}">${mediaHTML(r, 'rnd-emoji')}</span>
          <span class="rnd-name">${esc(r.title)}<small>${esc(r.categories.join(', '))}</small></span>
          <span class="rnd-check" aria-hidden="true">${ICON.check || '✓'}</span>
        </button>`).join('')}
        <p class="rnd-nothing" hidden>No hay recetas así</p>
      </div>
    </div>
    <div class="rnd-result" hidden></div>
    <div class="rnd-actions">
      <button type="button" class="rnd-go" data-spin>🎲 ¡Sorpréndeme! <small></small></button>
    </div>`, 'random-menu');

  // Filtro de la lista de «Elijo yo cuáles» (solo para buscar; no cambia lo marcado).
  let fCat = '';
  let fText = '';
  const visible = () => [...sheet.querySelectorAll('[data-rid]')].filter((b) => !b.hidden);
  function filterList() {
    const q = foldText(fText.trim());
    const words = q ? q.split(/\s+/) : [];
    let shown = 0;
    sheet.querySelectorAll('[data-rid]').forEach((b) => {
      const r = app.recipes.find((x) => x.id === b.dataset.rid);
      const hay = r ? foldText([r.title, r.ingredients.join(' '), r.categories.join(' ')].join(' ')) : '';
      const ok = r && (!fCat || r.categories.includes(fCat)) && words.every((w) => hay.includes(w));
      b.hidden = !ok;
      if (ok) shown++;
    });
    sheet.querySelector('.rnd-nothing').hidden = shown > 0;
    sheet.querySelectorAll('[data-fcat]').forEach((b) => { const on = b.dataset.fcat === fCat; b.classList.toggle('on', on); b.classList.toggle('solid', on); });
    sheet.querySelector('[data-bulk="all"]').disabled = !shown;
  }
  sheet.querySelector('.rnd-search input').addEventListener('input', (e) => { fText = e.target.value; filterList(); });

  function paint() {
    sheet.querySelector('.rnd-count').textContent = st.ids.length === 1 ? '1 marcada' : `${st.ids.length} marcadas`;
    sheet.querySelector('[data-bulk="none"]').disabled = !st.ids.length;
    sheet.querySelectorAll('[data-mode]').forEach((b) => { const on = b.dataset.mode === st.mode; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    sheet.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== st.mode; });
    sheet.querySelectorAll('[data-rcat]').forEach((b) => {
      const on = b.dataset.rcat ? st.cats.includes(b.dataset.rcat) : !st.cats.length;
      b.classList.toggle('on', on); b.classList.toggle('solid', on);
    });
    sheet.querySelectorAll('[data-rid]').forEach((b) => b.classList.toggle('on', st.ids.includes(b.dataset.rid)));
    const n = pool().length;
    const go = sheet.querySelector('[data-spin]');
    go.disabled = n < 1;
    go.querySelector('small').textContent = !n ? 'no hay ninguna' : n === 1 ? 'solo hay 1' : `entre ${n}`;
  }

  let spinning = false;
  function spin() {
    const list = pool();
    if (!list.length || spinning) return;
    spinning = true;
    const pick = list[Math.floor(Math.random() * list.length)];
    const box = sheet.querySelector('.rnd-result');
    sheet.querySelectorAll('.rnd-pane, .rnd-mode').forEach((x) => { x.hidden = true; });
    box.hidden = false;
    const show = (r, final) => {
      box.innerHTML = `
        <div class="rnd-card ${final ? 'final' : ''}">
          <div class="rnd-media" style="${catColors(r)}">${mediaHTML(r, 'rnd-big')}</div>
          <div class="rnd-title">${esc(r.title)}</div>
          <div class="rnd-meta">${esc([r.owner ? `de ${ownerName(r.owner)}` : '', r.categories.join(', '), fmtTime(r.time)].filter(Boolean).join(' · '))}</div>
        </div>`;
    };
    const actions = sheet.querySelector('.rnd-actions');
    actions.innerHTML = '<button type="button" class="rnd-go" disabled>Sorteando…</button>';
    // Ruleta: pasa por las recetas cada vez más despacio hasta pararse en la elegida.
    const steps = motionOk() && list.length > 1 ? 16 : 0;
    let i = 0;
    const order = list.slice().sort(() => Math.random() - 0.5);
    const tick = () => {
      if (i < steps) {
        show(order[i % order.length], false);
        i++;
        setTimeout(tick, 45 + i * i * 1.3);
        return;
      }
      show(pick, true);
      const card = box.querySelector('.rnd-card');
      pop(card);
      sparkle(card, '#f2b533');
      haptic();
      spinning = false;
      actions.innerHTML = `
        <button type="button" class="rnd-again" data-again>🎲 Otra vez</button>
        <button type="button" class="rnd-go" data-open="${esc(pick.id)}">Ver receta ›</button>`;
    };
    tick();
  }

  sheet.addEventListener('click', (e) => {
    const t = e.target;
    const mode = t.closest('[data-mode]');
    if (mode) { st.mode = mode.dataset.mode; save(); haptic(); paint(); return; }
    const rc = t.closest('[data-rcat]');
    if (rc) {
      const c = rc.dataset.rcat;
      st.cats = !c ? [] : st.cats.includes(c) ? st.cats.filter((x) => x !== c) : [...st.cats, c];
      save(); haptic(); pop(rc); paint();
      return;
    }
    const fc = t.closest('[data-fcat]');
    if (fc) { fCat = fc.dataset.fcat; haptic(); filterList(); return; }
    const bulk = t.closest('[data-bulk]');
    if (bulk) {
      if (bulk.dataset.bulk === 'none') st.ids = [];
      else st.ids = [...new Set([...st.ids, ...visible().map((b) => b.dataset.rid)])];
      save(); haptic(); paint();
      return;
    }
    const ri = t.closest('[data-rid]');
    if (ri) {
      const id = ri.dataset.rid;
      st.ids = st.ids.includes(id) ? st.ids.filter((x) => x !== id) : [...st.ids, id];
      save(); haptic(); paint();
      if (st.ids.includes(id)) pop(ri.querySelector('.rnd-check'));
      return;
    }
    if (t.closest('[data-spin]') || t.closest('[data-again]')) { haptic(); spin(); return; }
    const open = t.closest('[data-open]');
    if (open) { close(); setTimeout(() => go(`#/r/${encodeURIComponent(open.dataset.open)}`), 180); }
  });
  filterList();
  paint();
}

/** Hoja que sube desde abajo, para elegir de una lista larga. */
function bottomSheet(inner, cls = '') {
  const wrap = document.createElement('div');
  wrap.className = `unit-menu ${cls}`;
  wrap.innerHTML = `<div class="um-sheet" role="dialog"><div class="um-grab"></div>${inner}</div>`;
  $app.append(wrap);
  const sheet = wrap.querySelector('.um-sheet');
  animate(wrap, [{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
  animate(sheet, [{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.32,.72,0,1)' });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    animate(sheet, [{ transform: 'none' }, { transform: 'translateY(100%)' }], { duration: 260, easing: 'ease-in', fill: 'forwards' });
    animate(wrap, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' }).then(() => wrap.remove());
  };
  // Solo al tocar el fondo oscuro (no un botón de la hoja que se acaba de cambiar) o «Hecho».
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
  return { wrap, sheet, close };
}

function filteredRecipes(onlyFav) {
  const q = normalize(app.query.trim());
  return app.recipes
    .filter((r) => !onlyFav || r.favorite)
    .filter((r) => app.category === 'Todas' || r.categories.includes(app.category))
    .filter((r) => !q || normalize(`${r.title} ${r.categories.join(' ')} ${ownerName(r.owner)} ${r.ingredients.join(' ')} ${r.notes}`).includes(q))
    .sort((a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base' }));
}

/** La receta «para hoy»: cambia cada día y es la misma durante todo el día. */
function recipeOfTheDay() {
  if (!app.recipes.length) return null;
  const d = new Date();
  const day = Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
  const list = app.recipes.slice().sort((a, b) => a.created - b.created);
  return list[(day * 7 + 3) % list.length];
}

/* ---------- Usuarios ---------- */

function avatarHTML(id, cls = '') {
  const u = userById(id);
  if (!u) return '';
  return `<span class="avatar ${cls}" style="--u:${u.color};--u2:${u.color2 || u.color}" title="${esc(u.name)}" aria-hidden="true">${u.portrait ? portraitSVG(u.portrait) : `<span class="av-e">${u.emoji}</span>`}</span>`;
}

function ownerName(id) {
  return userById(id)?.name || '';
}

/** Elegir quién eres (la primera vez y desde Ajustes). Devuelve la promesa del usuario elegido. */
function chooseUser({ title = '¿Quién eres?', message = 'Así sabremos de quién es cada receta que añadas.' } = {}) {
  return new Promise((resolve) => {
    const me = currentUser()?.id;
    const wrap = document.createElement('div');
    wrap.className = 'who';
    wrap.innerHTML = `
      <div class="who-card" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="who-emoji" aria-hidden="true">👋</div>
        <h2>${esc(title)}</h2>
        <p>${esc(message)}</p>
        <div class="who-list">
          ${USERS.map((u) => `<button type="button" class="who-btn ${u.id === me ? 'on' : ''}" data-user="${u.id}" style="--u:${u.color}">
            ${avatarHTML(u.id, 'big')}<span>${esc(u.name)}</span></button>`).join('')}
        </div>
      </div>`;
    $app.append(wrap);
    animate(wrap, [{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
    animate(wrap.querySelector('.who-card'), [{ transform: 'scale(.9) translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,1.3,.4,1)' });
    stagger(wrap.querySelectorAll('.who-btn'), 60);
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-user]');
      if (!b) return;
      localStorage.setItem(USER_KEY, b.dataset.user);
      haptic();
      sparkle(b.querySelector('.avatar'));
      animate(wrap, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, delay: 180, fill: 'forwards' }).then(() => {
        wrap.remove();
        resolve(userById(b.dataset.user));
      });
    });
  });
}

function cardHTML(r) {
  return `
    <button type="button" class="card" data-open="${esc(r.id)}">
      <div class="card-img" style="${catColors(r)}">
        ${mediaHTML(r, 'card-emoji')}
        ${r.time ? `<span class="card-time">${ICON.clock}${fmtTime(r.time)}</span>` : ''}
        ${r.favorite ? `<span class="card-fav" aria-label="Favorita">${ICON.heartFill}</span>` : ''}
      </div>
      <div class="card-name">${esc(r.title)}</div>
      <div class="card-sub">${r.owner ? `${avatarHTML(r.owner, 'mini')}<span class="card-owner">${esc(ownerName(r.owner))}</span> · ` : ''}${esc(r.categories.join(', '))}</div>
    </button>`;
}

function featureHTML(r) {
  const meta = [r.owner ? `de ${ownerName(r.owner)}` : '', r.categories.join(', '), fmtTime(r.time), r.servings ? plural(r.servings, 'ración', 'raciones') : ''].filter(Boolean).join(' · ');
  return `
    <button type="button" class="feature" data-open="${esc(r.id)}" style="${catColors(r)}">
      <div class="feature-media">${mediaHTML(r, 'feature-emoji')}</div>
      <div class="feature-shade"></div>
      <div class="feature-text">
        <span class="feature-kicker">${ICON.sparkles}Para hoy</span>
        <span class="feature-title">${esc(r.title)}</span>
        <span class="feature-meta">${esc(meta)}</span>
      </div>
    </button>`;
}

function installHintHTML() {
  if (standalone || !isIOS || localStorage.getItem('recetas-hint-off')) return '';
  return `
    <div class="hint-card">
      <div class="hint-ico">${ICON.share}</div>
      <div class="hint-text"><strong>Instálala en tu iPhone</strong>Pulsa Compartir y luego «Añadir a pantalla de inicio».</div>
      <button type="button" class="hint-x" data-act="hint-off" aria-label="Cerrar">${ICON.close}</button>
    </div>`;
}

function HomePage(page) {
  const onlyFav = page.route.name === 'fav';
  const el = page.el;
  const title = onlyFav ? 'Favoritas' : `<span class="brand-name">${esc(APP_NAME)}</span>${APP_SUB ? `<small class="brand-sub">${esc(APP_SUB)}</small>` : ''}`;
  const cats = ['Todas', ...CATEGORIES];

  const [gEmoji, gText] = greeting();
  el.innerHTML = `
    <div class="scroller">
      <header class="large-head">
        ${floatersHTML()}
        <p class="eyebrow">${esc(todayLabel())}</p>
        <div class="title-row">
          <h1 class="large-title ${onlyFav ? '' : 'brand'}">${title}</h1>
          <button type="button" class="round-btn" data-act="random" aria-label="Receta al azar">${ICON.dice}</button>
        </div>
        <p class="greeting"><span class="wave">${onlyFav ? '💛' : gEmoji}</span>${onlyFav ? 'Las que más te gustan, siempre a mano' : gText}</p>
      </header>
      <div class="family-slot">${onlyFav ? '' : familyHintHTML()}</div>
      ${onlyFav ? '' : installHintHTML()}
      <label class="search">
        ${ICON.search}
        <input type="search" enterkeyhint="search" placeholder="Buscar recetas o ingredientes" autocomplete="off" value="${esc(app.query)}">
        <button type="button" class="search-x" data-act="clear" aria-label="Borrar búsqueda" ${app.query ? '' : 'hidden'}>${ICON.close}</button>
      </label>
      <div class="chips" role="tablist" aria-label="Categorías">
        <span class="chip-pill" aria-hidden="true"></span>
        ${cats.map((c) => `<button type="button" role="tab" class="chip ${app.category === c ? 'on' : ''}" data-cat="${c}" aria-selected="${app.category === c}"><span class="chip-e">${CAT_EMOJI[c]}</span>${c}</button>`).join('')}
      </div>
      <div class="results"></div>
    </div>
    <div class="nav-bar" aria-hidden="true"><span>${title}</span></div>
    <button type="button" class="fab" data-act="new" aria-label="Nueva receta">${ICON.plus}</button>
    ${tabBarHTML(onlyFav ? 'fav' : 'home')}`;

  const scroller = el.querySelector('.scroller');
  const results = el.querySelector('.results');
  const input = el.querySelector('.search input');
  const clearBtn = el.querySelector('.search-x');
  const chips = el.querySelector('.chips');
  const pill = el.querySelector('.chip-pill');
  const navBar = el.querySelector('.nav-bar');

  function draw(anim) {
    const list = filteredRecipes(onlyFav);
    const filtering = app.query.trim() || app.category !== 'Todas';
    if (!list.length) {
      const none = !app.recipes.length;
      const [emoji, head, text] = none
        ? ['🍳', 'Tu recetario está vacío', 'Pulsa + para guardar tu primera receta.']
        : onlyFav && !filtering
          ? ['💛', 'Sin favoritas todavía', 'Toca el corazón de una receta y aparecerá aquí.']
          : ['🔍', 'Nada por aquí', 'Prueba con otra palabra o categoría.'];
      results.innerHTML = `<div class="empty"><div class="empty-emoji bob">${emoji}</div><strong>${head}</strong><p>${text}</p></div>`;
    } else {
      const feat = !onlyFav && !filtering && app.recipes.length >= 3 ? recipeOfTheDay() : null;
      const label = onlyFav ? 'Tus favoritas' : filtering ? 'Resultados' : 'Todas las recetas';
      results.innerHTML = `
        ${feat ? featureHTML(feat) : ''}
        <div class="sec-label">${label}<span>${list.length}</span></div>
        <div class="grid">${list.map(cardHTML).join('')}</div>`;
    }
    if (anim) stagger(results.querySelectorAll('.feature, .card, .empty'));
  }

  function placePill(smooth) {
    const on = chips.querySelector('.chip.on');
    if (!on) return;
    pill.classList.toggle('instant', !smooth);
    pill.style.width = `${on.offsetWidth}px`;
    pill.style.transform = `translateX(${on.offsetLeft}px)`;
    const target = on.offsetLeft - (chips.clientWidth - on.offsetWidth) / 2;
    chips.scrollTo({ left: Math.max(0, target), behavior: smooth && motionOk() ? 'smooth' : 'auto' });
  }

  input.addEventListener('input', () => {
    app.query = input.value;
    clearBtn.hidden = !app.query;
    draw(false);
  });

  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-open], [data-cat], [data-act]');
    if (!t) return;
    if (t.dataset.open) { go(`#/r/${encodeURIComponent(t.dataset.open)}`); return; }
    if (t.dataset.cat) {
      if (app.category === t.dataset.cat) return;
      haptic();
      app.category = t.dataset.cat;
      chips.querySelectorAll('.chip').forEach((c) => {
        c.classList.toggle('on', c === t);
        c.setAttribute('aria-selected', String(c === t));
      });
      placePill(true);
      draw(true);
      return;
    }
    switch (t.dataset.act) {
      case 'new': haptic(); go('#/new'); break;
      case 'family': haptic(); go('#/ajustes'); break;
      case 'clear': app.query = ''; input.value = ''; clearBtn.hidden = true; draw(true); input.focus(); break;
      case 'hint-off': {
        localStorage.setItem('recetas-hint-off', '1');
        const card = t.closest('.hint-card');
        animate(card, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], { duration: 220, fill: 'forwards' }).then(() => card.remove());
        break;
      }
      case 'random': {
        if (!app.recipes.length) { toast('No hay recetas'); return; }
        haptic();
        animate(t.querySelector('svg'), [{ transform: 'rotate(0)' }, { transform: 'rotate(360deg) scale(1.15)' }, { transform: 'rotate(360deg)' }], { duration: 500 });
        randomSheet(onlyFav);
        break;
      }
    }
  });

  let ticking = false;
  scroller.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      navBar.classList.toggle('show', scroller.scrollTop > 58);
    });
  }, { passive: true });

  draw(true);
  requestAnimationFrame(() => placePill(false));

  page.refresh = () => {
    const y = scroller.scrollTop;
    // Puede que la búsqueda o la categoría se hayan cambiado desde otra pantalla.
    if (input.value !== app.query) { input.value = app.query; clearBtn.hidden = !app.query; }
    el.querySelectorAll('[data-cat]').forEach((b) => { const on = b.dataset.cat === app.category; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    paintHint();
    placePill(false);
    draw(false);
    scroller.scrollTop = y;
  };
  const paintHint = () => { if (!onlyFav) el.querySelector('.family-slot').innerHTML = familyHintHTML(); };
  page.destroy = Sync.onStatus(paintHint);
}

/* =========================================================
 * Ficha de una receta
 * ========================================================= */

function DetailPage(page) {
  const id = page.route.id;
  const el = page.el;
  if (!app.checked.has(id)) app.checked.set(id, new Set());
  const checked = app.checked.get(id);
  let raf = 0;

  const servingsOf = (r) => app.servings.get(id) ?? r.servings;
  const factorOf = (r) => (r.servings ? servingsOf(r) / r.servings : 1);

  function stepsHTML(r) {
    return r.steps.map((s, i) => `
      <li class="step">
        ${stepIconHTML(s, i + 1)}
        <div class="step-body">
          <p>${esc(s)}</p>
          ${timerChipsHTML(s, `${r.title} · paso ${i + 1}`)}
        </div>
      </li>`).join('');
  }

  function ingredientsListHTML(r) {
    const f = factorOf(r);
    return r.ingredients.map((ing, i) => `
      <li class="ing ${checked.has(i) ? 'done' : ''}" data-i="${i}" role="checkbox" aria-checked="${checked.has(i)}" tabindex="0">
        <span class="tick">${ICON.check}</span>
        ${ingredientIconHTML(ing)}
        <span class="ing-t">${ingredientHTML(scaleIngredient(ing, f))}</span>
      </li>`).join('');
  }

  const countText = (r) => (checked.size ? `${checked.size} de ${r.ingredients.length} listos` : 'Toca para ir tachando');

  function render() {
    const r = getRecipe(id);
    if (!r) return;
    const y = el.querySelector('.scroller')?.scrollTop || 0;
    const serv = servingsOf(r);
    el.innerHTML = `
      <div class="scroller">
        <div class="d-hero" style="${catColors(r)}">
          <div class="d-hero-media">${mediaHTML(r, 'd-emoji')}</div>
          <div class="d-hero-shade"></div>
        </div>
        <article class="d-body">
          <div class="d-cat">${r.categories.map((c) => `<span>${esc(c)}</span>`).join('')}</div>
          <h1 class="d-title">${esc(r.title)}</h1>
          ${r.owner ? `<div class="d-owner">${avatarHTML(r.owner)}<span>Receta de <b>${esc(ownerName(r.owner))}</b></span></div>` : ''}
          <div class="d-meta">
            ${r.time ? `<span>${ICON.clock}${fmtTime(r.time)}</span>` : ''}
            ${r.ingredients.length ? `<span>${ICON.book}${plural(r.ingredients.length, 'ingrediente', 'ingredientes')}</span>` : ''}
            ${r.cooked ? `<span>${ICON.flame}Hecha ${plural(r.cooked, 'vez', 'veces')}</span>` : ''}
          </div>

          ${r.ingredients.length ? `
          <section class="d-sec">
            <div class="d-sec-head">
              <h2><span class="h-e">🧂</span>Ingredientes</h2>
              ${r.servings ? `
              <div class="stepper" aria-label="Raciones">
                <button type="button" data-act="less" aria-label="Menos raciones" ${serv <= 1 ? 'disabled' : ''}>−</button>
                <span class="stepper-val"><b class="serv-n">${serv}</b><small class="serv-l">${serv === 1 ? 'ración' : 'raciones'}</small></span>
                <button type="button" data-act="more" aria-label="Más raciones">+</button>
              </div>` : ''}
            </div>
            <ul class="ings">${ingredientsListHTML(r)}</ul>
            <p class="ing-count">${countText(r)}</p>
          </section>` : ''}

          ${r.steps.length ? `
          <section class="d-sec">
            <div class="d-sec-head"><h2><span class="h-e">👩‍🍳</span>Preparación</h2><span class="d-sec-sub">${plural(r.steps.length, 'paso', 'pasos')}</span></div>
            <ol class="steps">${stepsHTML(r)}</ol>
          </section>` : ''}

          ${r.notes ? `
          <section class="d-sec">
            <div class="d-sec-head"><h2><span class="h-e">📝</span>Notas</h2></div>
            <div class="notes"><span class="notes-pin" aria-hidden="true">📌</span>${esc(r.notes)}</div>
          </section>` : ''}

          ${!r.ingredients.length && !r.steps.length ? `
          <div class="empty small"><div class="empty-emoji">📝</div><strong>Receta sin completar</strong><p>Pulsa el lápiz para añadir ingredientes y pasos.</p></div>` : ''}
        </article>
      </div>
      <header class="d-bar">
        <div class="d-bar-bg"></div>
        <button type="button" class="glass-btn" data-act="back" aria-label="Volver">${ICON.back}</button>
        <div class="d-bar-title">${esc(r.title)}</div>
        <button type="button" class="glass-btn fav-btn ${r.favorite ? 'on' : ''}" data-act="fav" aria-label="${r.favorite ? 'Quitar de favoritas' : 'Añadir a favoritas'}" aria-pressed="${r.favorite}">${r.favorite ? ICON.heartFill : ICON.heart}</button>
        <button type="button" class="glass-btn" data-act="edit" aria-label="Editar">${ICON.edit}</button>
      </header>
      ${r.steps.length ? `<div class="d-cta"><button type="button" class="cta" data-act="cook">${ICON.play}<span>Empezar a cocinar</span></button></div>` : ''}`;

    const scroller = el.querySelector('.scroller');
    scroller.scrollTop = y;
    scroller.addEventListener('scroll', onScroll, { passive: true });
    update();
    requestAnimationFrame(update); // la primera vez aún no está en pantalla y no se puede medir
  }

  /** Parallax de la foto y la barra de arriba, que se vuelve sólida al pasar la foto. */
  function update() {
    const scroller = el.querySelector('.scroller');
    const hero = el.querySelector('.d-hero');
    const media = el.querySelector('.d-hero-media');
    const bar = el.querySelector('.d-bar');
    if (!scroller || !hero) return;
    const y = scroller.scrollTop, H = hero.offsetHeight;
    if (motionOk()) {
      media.style.transform = y < 0 ? `translateY(${y}px) scale(${(H - y) / H})` : `translateY(${Math.min(y, H) * 0.42}px)`;
    }
    bar.classList.toggle('solid', y > H - 110);
  }

  function onScroll() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; update(); });
  }

  function toggleIngredient(li) {
    const r = getRecipe(id);
    const i = Number(li.dataset.i);
    const on = !checked.has(i);
    if (on) checked.add(i); else checked.delete(i);
    li.classList.toggle('done', on);
    li.setAttribute('aria-checked', String(on));
    haptic();
    if (on) pop(li.querySelector('.tick'));
    el.querySelector('.ing-count').textContent = countText(r);
    if (on && checked.size === r.ingredients.length) toast('¡Todo listo para empezar! 👌');
  }

  el.addEventListener('click', (e) => {
    const li = e.target.closest('.ing');
    if (li) { toggleIngredient(li); return; }
    const chip = e.target.closest('[data-timer]');
    if (chip) { startTimer(Number(chip.dataset.timer), chip.dataset.label); pop(chip); return; }
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const r = getRecipe(id);
    switch (t.dataset.act) {
      case 'back': back(); break;
      case 'edit': go(`#/edit/${encodeURIComponent(id)}`); break;
      case 'cook': haptic(); openCook(r, factorOf(r), servingsOf(r)); break;
      case 'fav': {
        r.favorite = !r.favorite;
        r.updated = Date.now();
        persist();
        haptic();
        t.classList.toggle('on', r.favorite);
        t.setAttribute('aria-pressed', String(r.favorite));
        t.setAttribute('aria-label', r.favorite ? 'Quitar de favoritas' : 'Añadir a favoritas');
        t.innerHTML = r.favorite ? ICON.heartFill : ICON.heart;
        pop(t);
        if (r.favorite) sparkle(t);
        toast(r.favorite ? 'Añadida a favoritas' : 'Quitada de favoritas');
        break;
      }
      case 'less':
      case 'more': {
        const dir = t.dataset.act === 'more' ? 1 : -1;
        const n = Math.max(1, servingsOf(r) + dir);
        if (n === servingsOf(r)) return;
        app.servings.set(id, n);
        haptic();
        flipNumber(el.querySelector('.serv-n'), String(n), dir);
        el.querySelector('.serv-l').textContent = n === 1 ? 'ración' : 'raciones';
        el.querySelector('[data-act="less"]').disabled = n <= 1;
        el.querySelectorAll('.ing').forEach((li) => {
          const i = Number(li.dataset.i);
          const txt = li.querySelector('.ing-t');
          const next = ingredientHTML(scaleIngredient(r.ingredients[i], factorOf(r)));
          if (txt.innerHTML !== next) {
            txt.innerHTML = next;
            const b = txt.querySelector('b');
            if (b) animate(b, [{ color: 'var(--accent)', transform: 'scale(1.12)' }, { transform: 'none' }], { duration: 380 });
          }
        });
        break;
      }
    }
  });

  el.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('ing')) {
      e.preventDefault();
      toggleIngredient(e.target);
    }
  });

  render();
  page.refresh = render;
  page.destroy = () => cancelAnimationFrame(raf);
}

/* =========================================================
 * Formulario (nueva receta / editar)
 * ========================================================= */

/** Reduce una foto a `max` píxeles de lado y la devuelve como JPEG. */
function resizeImage(file, max) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('sin imagen'))), 'image/jpeg', 0.84);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagen no válida')); };
    img.src = url;
  });
}

/* ---------- Autocompletado de ingredientes ---------- */

const UNIT_WORDS = 'kg|g|gr|grs|gramos?|mg|l|litros?|ml|cl|dl|cucharad(?:a|ita)s?(?:\\s+soperas?)?|cdas?|cdtas?|tazas?|vasos?|pizcas?|sobres?|dientes?|hojas?|ramas?|ramitas?|latas?|botes?|puñados?|chorritos?|chorros?|rodajas?|lonchas?|filetes?|trozos?|unidad(?:es)?|piezas?|manojos?|gotas?|copas?|medidas?|cabezas?|tarros?|paquetes?|bolsas?|tabletas?|vainas?|tallos?|ramilletes?|bolas?|lomos?|láminas?|hebras?|rebanadas?|un|una|unos|unas|medio|media';
const QTY_PREFIX_RE = new RegExp(`^\\s*(?:[\\d½¼¾⅓⅔]+(?:[.,/]\\d+)?(?:\\s*(?:-|a)\\s*[\\d½¼¾]+(?:[.,/]\\d+)?)?\\s*)?(?:(?:${UNIT_WORDS})\\.?\\s+(?:de\\s+yogur(?:es)?\\s+)?)*(?:de\\s+)?`, 'i');
const UNIT_ONLY_RE = new RegExp(`^(?:${UNIT_WORDS}|de)$`, 'i');

/** «200 g de harina» → { prefix: '200 g de ', name: 'harina' }. */
function splitIngredient(text) {
  const prefix = QTY_PREFIX_RE.exec(text)?.[0] || '';
  return { prefix, name: text.slice(prefix.length) };
}

/** Hasta `max` ingredientes que empiezan (o tienen una palabra que empieza) por lo escrito, cada uno una sola vez. */
function suggestIngredients(fragment, own = [], max = 6) {
  const f = foldText(fragment).trim();
  if (f.length < 2 || UNIT_ONLY_RE.test(f)) return [];
  const seen = new Set();
  const starts = [], words = [];
  for (const written of [...own, ...INGREDIENT_SUGGESTIONS]) {
    const name = ingredientLabel(written); // «huevos batidos» → «huevos»
    const n = foldText(name);
    const id = ingredientId(name);
    if (seen.has(id) || n === f) continue;
    if (n.startsWith(f)) { seen.add(id); starts.push(name); } else if (n.includes(` ${f}`)) { seen.add(id); words.push(name); }
    if (starts.length >= max) break;
  }
  return [...starts, ...words].slice(0, max);
}

/* ---------- Lista que crece sola (ingredientes y pasos del formulario) ---------- */

/**
 * Un recuadro por ingrediente o por paso. Al escribir en el último aparece otro vacío debajo;
 * Intro salta al siguiente, Borrar en uno vacío lo quita y, si se pega un texto con varias líneas,
 * cada línea va a su recuadro.
 */
function listEditor(box, kind, initial) {
  const isStep = kind === 'step';
  const placeholder = isStep ? 'Describe el paso…' : 'Añade un ingrediente…';
  const rows = () => [...box.querySelectorAll('.le-row')];
  const inputOf = (row) => row.querySelector('.le-input');

  // Autocompletado: primero lo que ya usas en tus recetas, luego los ingredientes más corrientes.
  const own = isStep ? [] : [...new Set(app.recipes.flatMap((r) => r.ingredients.map((x) => splitIngredient(x).name.trim().toLowerCase())).filter((n) => n.length > 2 && n.length < 40))];
  let sug = null, sugRow = null;
  function hideSuggestions() {
    sug?.remove();
    sug = null; sugRow = null;
  }
  function suggest(row) {
    const input = inputOf(row);
    const atEnd = input.selectionStart == null || input.selectionStart === input.value.length;
    const { prefix, name } = splitIngredient(input.value);
    const list = atEnd ? suggestIngredients(name, own) : [];
    if (!list.length) { hideSuggestions(); return; }
    if (!sug || sugRow !== row) {
      hideSuggestions();
      sug = document.createElement('div');
      sug.className = 'le-sug';
      sug.setAttribute('role', 'listbox');
      sug.addEventListener('pointerdown', (e) => e.preventDefault()); // que el teclado no se cierre
      sug.addEventListener('mousedown', (e) => e.preventDefault());
      sug.addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (!b || !sugRow) return;
        const r = sugRow;
        const inp = inputOf(r);
        const { prefix: pre } = splitIngredient(inp.value);
        const v = b.dataset.v;
        inp.value = pre ? pre + v : upperFirst(v);
        absorbQuantity(r);
        inp.value = upperFirst(inp.value);
        haptic();
        hideSuggestions();
        markDirty(r);
        refresh(r, true);
        ensureTrailing();
        afterName(r);
      });
      row.after(sug);
      sugRow = row;
      animate(sug, [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 180 });
    }
    sug.innerHTML = list.map((v) => `<button type="button" class="sug" role="option" data-v="${esc(v)}">${ingredientSVG(ingredientKey(v))}<span>${esc(v)}</span></button>`).join('');
    sug.scrollLeft = 0;
    void prefix;
  }
  if (!isStep) {
    box.addEventListener('focusout', () => setTimeout(() => { if (!box.contains(document.activeElement)) hideSuggestions(); }, 120));
  }

  function make(value) {
    const row = document.createElement('div');
    row.className = `le-row ${isStep ? 'le-step' : 'le-ing'}`;
    row.innerHTML = `
      ${isStep ? '<span class="le-step-ico" aria-hidden="true"></span>' : '<span class="le-ico" aria-hidden="true"></span>'}
      ${isStep
        ? `<textarea class="le-input" rows="1" enterkeyhint="next" placeholder="${placeholder}" aria-label="Paso"></textarea>`
        : `<textarea class="le-input" rows="1" enterkeyhint="next" autocomplete="off" autocapitalize="sentences" placeholder="${placeholder}" aria-label="Ingrediente"></textarea>`}
      ${isStep ? '<span class="le-timer" hidden></span>' : `<span class="le-amount">
        <input class="le-qty" type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" placeholder="0" aria-label="Cantidad">
        <button type="button" class="le-unit-btn" aria-haspopup="listbox" aria-label="Unidad"><span class="le-unit-e"></span><span class="le-unit-t"></span></button>
        <select class="le-unit" hidden tabindex="-1" aria-hidden="true">${unitOptionsHTML('ud')}</select>
      </span>`}
      <button type="button" class="le-x" tabindex="-1" aria-label="Quitar">${ICON.close}</button>`;
    if (isStep) {
      inputOf(row).value = value;
    } else {
      // La línea guardada («200 g de harina») se reparte en sus tres casillas.
      const p = parseIngredientLine(value);
      inputOf(row).value = p.name;
      row.querySelector('.le-qty').value = p.qty;
      row.querySelector('.le-unit').value = p.unit || defaultUnit(p.name);
      row.unitChosen = !!p.unit; // la unidad ya venía en la receta: no se cambia sola
      row.orig = value; // si no se toca la fila, se guarda tal cual estaba
    }
    return row;
  }

  /* --- Cantidad y unidad (solo ingredientes) --- */
  const qtyOf = (row) => row.querySelector('.le-qty');
  const unitOf = (row) => row.querySelector('.le-unit');
  const lineOf = (row) => {
    if (isStep) return inputOf(row).value.trim();
    if (!row.dirty && row.orig) return row.orig;
    const name = inputOf(row).value.trim();
    const qty = qtyOf(row).value.trim();
    // Si escribieron todo en la casilla del nombre («200 g harina»), se respeta.
    if (!qty && LEAD_QTY_RE.test(`${name} `) && /^\s*[\d½¼¾⅓⅔]/.test(name)) return name;
    return composeIngredient({ qty, unit: unitOf(row).value, name });
  };
  function markDirty(row) { row.dirty = true; }
  /** «200 g de harina» escrito en el nombre: la cantidad y la unidad pasan a su sitio. */
  function absorbQuantity(row) {
    const input = inputOf(row);
    const p = parseIngredientLine(input.value);
    if (!p.qty || !p.name.trim()) return false;
    input.value = upperFirst(p.name);
    qtyOf(row).value = p.qty;
    if (p.unit && p.unit !== 'ud') { unitOf(row).value = p.unit; row.unitChosen = true; }
    return true;
  }
  /** Menú propio para elegir la unidad (el del sistema no se puede decorar). */
  function openUnitMenu(row) {
    const sel = unitOf(row);
    const name = inputOf(row).value.trim();
    const rec = name ? defaultUnit(name) : '';
    const wrap = document.createElement('div');
    wrap.className = 'unit-menu';
    wrap.innerHTML = `
      <div class="um-sheet" role="listbox" aria-label="Unidad">
        <div class="um-grab"></div>
        <div class="um-head">${name ? `${ingredientIconHTML(name)}<span>¿Cómo se mide <b>${esc(name.toLowerCase())}</b>?</span>` : '<span>Elige la unidad</span>'}</div>
        ${UNIT_GROUPS.map(([g, ids]) => `
          <div class="um-label">${g}</div>
          <div class="um-grid">${ids.map((id) => `
            <button type="button" class="um-opt ${id === sel.value ? 'on' : ''} ${id === rec ? 'rec' : ''}" data-u="${id}" role="option" aria-selected="${id === sel.value}">
              <span class="um-e">${UNIT_INFO[id][0]}</span>
              <span class="um-t">${UNIT_BY_ID.get(id)[1]}</span>
              <small>${UNIT_INFO[id][1]}</small>
              ${id === rec ? '<i class="um-rec">la suya</i>' : ''}
            </button>`).join('')}
          </div>`).join('')}
      </div>`;
    $app.append(wrap);
    const sheet = wrap.querySelector('.um-sheet');
    animate(wrap, [{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
    animate(sheet, [{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.32,.72,0,1)' });
    stagger(sheet.querySelectorAll('.um-opt'), 14, 20);
    const close = () => {
      animate(sheet, [{ transform: 'none' }, { transform: 'translateY(100%)' }], { duration: 260, easing: 'ease-in', fill: 'forwards' });
      animate(wrap, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' }).then(() => wrap.remove());
    };
    wrap.addEventListener('click', (e) => {
      const opt = e.target.closest('[data-u]');
      if (opt) {
        sel.value = opt.dataset.u;
        sheet.querySelectorAll('.um-opt').forEach((b) => b.classList.toggle('on', b === opt));
        pop(opt);
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        pop(row.querySelector('.le-amount'));
        setTimeout(close, 140);
      } else if (e.target === wrap) close();
    });
  }

  /** Tras elegir o escribir el ingrediente: a la cantidad (o a la fila siguiente si ya la tiene). */
  function afterName(row) {
    if (!qtyOf(row).value.trim() && unitOf(row).value !== 'gusto') {
      const q = qtyOf(row);
      q.focus();
      q.select?.();
      pop(row.querySelector('.le-amount'));
    } else nextRow(row);
  }
  function nextRow(row) {
    ensureTrailing();
    const next = row.nextElementSibling?.classList.contains('le-sug') ? row.nextElementSibling.nextElementSibling : row.nextElementSibling;
    if (next && !inputOf(next).value.trim()) focusEnd(next);
    else focusEnd(insertAfter(row, ''));
    renumber();
  }

  function grow(row) {
    const ta = inputOf(row);
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight}px`;
  }

  /** Icono, número, temporizador y si está vacío. */
  function refresh(row, animateIcon) {
    const v = inputOf(row).value.trim();
    row.classList.toggle('empty', !v);
    if (isStep) {
      const t = row.querySelector('.le-timer');
      const found = v ? findTimers(v) : [];
      t.hidden = !found.length;
      t.textContent = found.length ? `⏱ ${fmtDuration(found[0])}` : '';
      const ico = row.querySelector('.le-step-ico');
      const key = stepToolKey(v);
      if (ico.dataset.key !== key) {
        const n = ico.querySelector('.step-badge')?.textContent || '';
        ico.dataset.key = key;
        ico.innerHTML = `<span class="step-img" data-k="${key}">${stepSVG(key)}<b class="step-badge">${n}</b></span>`;
        if (animateIcon && v) pop(ico);
      }
    } else {
      const unit = unitOf(row);
      if (!row.unitChosen && v) unit.value = defaultUnit(v);
      row.classList.toggle('to-taste', unit.value === 'gusto');
      row.querySelector('.le-unit-e').textContent = UNIT_INFO[unit.value]?.[0] || '';
      row.querySelector('.le-unit-t').textContent = UNIT_BY_ID.get(unit.value)?.[1] || unit.value;
      const ico = row.querySelector('.le-ico');
      const html = ingredientIconHTML(v);
      if (ico.dataset.key !== html) {
        ico.dataset.key = html;
        ico.innerHTML = html;
        if (animateIcon && v) pop(ico);
      }
    }
    row.dataset.line = lineOf(row);
    grow(row);
  }

  function renumber() {
    if (isStep) rows().forEach((r, i) => { const b = r.querySelector('.step-badge'); if (b) b.textContent = String(i + 1); });
  }

  /** Siempre hay un recuadro vacío al final para seguir escribiendo. */
  function ensureTrailing() {
    const list = rows();
    const last = list[list.length - 1];
    if (!last || inputOf(last).value.trim()) {
      const row = make('');
      box.append(row);
      refresh(row);
      animate(row, [{ opacity: 0, transform: 'translateY(-6px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 300 });
    }
    renumber();
  }

  function insertAfter(row, value) {
    const n = make(value);
    row.after(n);
    refresh(n);
    animate(n, [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 260 });
    return n;
  }

  function focusEnd(row) {
    const i = inputOf(row);
    i.focus();
    const n = i.value.length;
    try { i.setSelectionRange(n, n); } catch { /* algunos tipos no lo permiten */ }
  }

  function removeRow(row) {
    const list = rows();
    if (list.length <= 1) {
      inputOf(row).value = '';
      if (!isStep) { qtyOf(row).value = ''; row.unitChosen = false; }
      markDirty(row);
      refresh(row);
      return;
    }
    row.classList.add('leaving');
    animate(row, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-14px)' }], { duration: 200, fill: 'forwards' })
      .then(() => { row.remove(); ensureTrailing(); });
  }

  /** Quita viñetas y números de un texto pegado («- 2 huevos», «3. Mezclar…»). */
  const cleanLine = (l) => l.replace(/^\s*(?:[-•*·–]+|\d+\s*[.)-]|paso\s*\d+\s*[:.)-]?)\s*/i, '').trim();

  box.addEventListener('input', (e) => {
    const row = e.target.closest('.le-row');
    if (!row) return;
    markDirty(row);
    refresh(row, true);
    ensureTrailing();
    if (!isStep && e.target === inputOf(row)) suggest(row);
  });

  box.addEventListener('change', (e) => {
    const row = e.target.closest('.le-row');
    if (!row || isStep) return;
    if (e.target.classList.contains('le-unit')) {
      row.unitChosen = true;
      markDirty(row);
      haptic();
      refresh(row);
      if (e.target.value !== 'gusto' && !qtyOf(row).value.trim()) qtyOf(row).focus();
    } else if (e.target === inputOf(row) && absorbQuantity(row)) {
      refresh(row, true);
    }
  });

  box.addEventListener('keydown', (e) => {
    const row = e.target.closest('.le-row');
    if (!row || e.isComposing) return;
    const input = inputOf(row);
    const inQty = !isStep && e.target === qtyOf(row);
    if (e.target.classList.contains('le-unit')) return;
    if (e.key === 'Escape' && sug) { e.stopPropagation(); hideSuggestions(); return; }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      hideSuggestions();
      if (!input.value.trim()) return;
      if (isStep || inQty) { nextRow(row); return; }
      if (absorbQuantity(row)) refresh(row, true);
      afterName(row);
    } else if (inQty) {
      if (e.key === 'Backspace' && !e.target.value) { e.preventDefault(); focusEnd(row); }
    } else if (e.key === 'Backspace' && !input.value && (isStep || !qtyOf(row).value) && rows().length > 1) {
      e.preventDefault();
      const prev = row.previousElementSibling || row.nextElementSibling;
      if (prev) focusEnd(prev);
      if (row !== rows()[rows().length - 1]) removeRow(row);
    }
  });

  box.addEventListener('paste', (e) => {
    const row = e.target.closest('.le-row');
    const text = e.clipboardData && e.clipboardData.getData('text');
    if (!row || !text || !/\n/.test(text.trim())) return;
    e.preventDefault();
    const lines = text.split(/\r?\n/).map(cleanLine).filter(Boolean);
    const input = inputOf(row);
    const start = input.selectionStart ?? input.value.length, end = input.selectionEnd ?? input.value.length;
    input.value = (input.value.slice(0, start) + lines[0] + input.value.slice(end)).trim();
    markDirty(row);
    if (!isStep) absorbQuantity(row);
    refresh(row, true);
    let cur = row;
    for (const l of lines.slice(1)) cur = insertAfter(cur, l);
    ensureTrailing();
    focusEnd(cur);
    haptic();
  });

  box.addEventListener('click', (e) => {
    const ub = e.target.closest('.le-unit-btn');
    if (ub) { haptic(); openUnitMenu(ub.closest('.le-row')); return; }
    const x = e.target.closest('.le-x');
    if (x) { haptic(); removeRow(x.closest('.le-row')); }
  });

  initial.forEach((v) => { const r = make(v); box.append(r); refresh(r); });
  ensureTrailing();
  requestAnimationFrame(() => rows().forEach(grow));

  return {
    values: () => rows().map(lineOf).filter(Boolean),
    /** Cambia toda la lista (al rellenar desde una receta escrita). */
    setValues(list) {
      hideSuggestions();
      rows().forEach((r) => r.remove());
      list.forEach((v) => { const r = make(v); box.append(r); refresh(r); });
      ensureTrailing();
      requestAnimationFrame(() => rows().forEach(grow));
      stagger(rows(), 30, 20);
    },
  };
}

function FormPage(page) {
  const el = page.el;
  const editing = page.route.name === 'edit';
  const orig = editing ? getRecipe(page.route.id) : null;
  const d = orig
    ? { ...orig, categories: [...orig.categories], ingredients: [...orig.ingredients], steps: [...orig.steps] }
    : cleanRecipe({ title: '', categories: app.category !== 'Todas' ? [app.category] : [], emoji: '🍝', servings: 2, owner: currentUser()?.id });
  /** Los iconos típicos (y el elegido, si es de los de «Ver todos»). */
  const iconRowHTML = () => (EMOJIS.includes(d.emoji) ? EMOJIS : [d.emoji, ...EMOJIS])
    .map((e) => `<button type="button" class="emoji ${e === d.emoji ? 'on' : ''}" data-emoji="${e}">${e}</button>`).join('');

  function pickEmoji() {
    const { sheet, close } = bottomSheet(`
      <div class="um-head"><span>Elige un icono</span></div>
      ${EMOJI_GROUPS.map(([g, list]) => `<div class="um-label">${g}</div><div class="emoji-grid">${list.map((e) => `<button type="button" class="emoji ${e === d.emoji ? 'on' : ''}" data-pick="${e}">${e}</button>`).join('')}</div>`).join('')}`, 'emoji-menu');
    stagger(sheet.querySelectorAll('.emoji-grid'), 40, 10);
    sheet.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (!b) return;
      d.emoji = b.dataset.pick;
      sheet.querySelectorAll('[data-pick]').forEach((x) => x.classList.toggle('on', x === b));
      pop(b);
      haptic();
      const row = el.querySelector('.emoji-row');
      row.innerHTML = iconRowHTML();
      row.scrollLeft = 0;
      if (!currentPhoto()) drawPhoto();
      setTimeout(close, 160);
    });
  }


  let photoBlob = null; // foto nueva elegida
  let photoRemoved = false;
  let previewURL = null;
  let saving = false;

  const currentPhoto = () => (photoBlob ? previewURL : !photoRemoved && d.hasPhoto ? photoURLs.get(d.id) : null);

  el.innerHTML = `
    <div class="sheet-grabber" aria-hidden="true"></div>
    <div class="sheet-head">
      <button type="button" class="head-btn cancel" data-act="cancel">${ICON.close}<span>Cancelar</span></button>
      <strong>${editing ? 'Editar receta' : 'Nueva receta'}</strong>
      <button type="button" class="head-btn save ${d.title.trim() ? 'ready' : ''}" data-act="save">${ICON.check}<span>Guardar</span></button>
    </div>
    <div class="scroller form">
      <div class="photo"></div>
      <input type="file" accept="image/*" class="photo-input" hidden>

      <button type="button" class="paste-recipe" data-act="paste-recipe">
        <span class="paste-ico" aria-hidden="true">📋</span>
        <span><b>¿La tienes escrita?</b><small>Pégala o escanéala y se rellena sola</small></span>
        ${ICON.chevron}
      </button>

      <input class="title-input" type="text" placeholder="Nombre de la receta" maxlength="80" autocomplete="off" enterkeyhint="next" value="${esc(d.title)}">

      <div class="field">
        <div class="f-label f-label-row"><span>Icono <span class="f-label-note">· si no tiene foto</span></span><button type="button" class="f-more" data-more="emoji">Ver todos <b>${EMOJI_GROUPS.reduce((n, g) => n + g[1].length, 0)}</b> ›</button></div>
        <div class="emoji-row">${iconRowHTML()}</div>
      </div>

      <div class="field">
        <div class="f-label">Categorías <span class="f-label-note">· puedes elegir varias</span></div>
        <div class="cat-row">${CATEGORIES.map((c) => `<button type="button" class="chip ${d.categories.includes(c) ? 'on solid' : ''}" data-category="${c}" aria-pressed="${d.categories.includes(c)}"><span class="chip-e">${CAT_EMOJI[c]}</span>${c}</button>`).join('')}</div>
      </div>


      <div class="field">
        <div class="f-label">De quién es</div>
        <div class="cat-row owner-row">${USERS.map((u) => `<button type="button" class="chip ${u.id === d.owner ? 'on solid' : ''}" data-owner="${u.id}" style="--u:${u.color}">${avatarHTML(u.id, 'mini')}${esc(u.name)}</button>`).join('')}</div>
      </div>

      <div class="field two">
        <div>
          <div class="f-label">Tiempo</div>
          <div class="num" data-k="time" data-step="5" data-min="0">
            <button type="button" data-d="-1" aria-label="Menos tiempo">−</button>
            <input type="text" inputmode="numeric" pattern="[0-9]*" value="${d.time || ''}" placeholder="0" aria-label="Minutos">
            <span>min</span>
            <button type="button" data-d="1" aria-label="Más tiempo">+</button>
          </div>
        </div>
        <div>
          <div class="f-label">Raciones</div>
          <div class="num" data-k="servings" data-step="1" data-min="1">
            <button type="button" data-d="-1" aria-label="Menos raciones">−</button>
            <input type="text" inputmode="numeric" pattern="[0-9]*" value="${d.servings || ''}" placeholder="—" aria-label="Raciones">
            <span>pers.</span>
            <button type="button" data-d="1" aria-label="Más raciones">+</button>
          </div>
        </div>
      </div>

      <div class="field">
        <div class="f-label">Ingredientes</div>
        <div class="le" data-list="ingredients"></div>
        <p class="f-hint">Escribe el ingrediente y salta solo a la cantidad, con su unidad ya puesta (tócala para cambiarla). Se recalcula al cambiar las raciones. Si pegas una lista, cada línea va a su sitio.</p>
      </div>

      <div class="field">
        <div class="f-label">Pasos</div>
        <div class="le" data-list="steps"></div>
        <p class="f-hint">Si pones un tiempo («20 minutos») tendrás un temporizador en ese paso.</p>
      </div>

      <div class="field">
        <div class="f-label">Notas</div>
        <textarea class="ta" data-k="notes" rows="2" placeholder="Trucos, variantes, de dónde salió…">${esc(d.notes)}</textarea>
      </div>

      ${editing ? `<button type="button" class="danger-btn" data-act="delete">${ICON.trash}Eliminar receta</button>` : ''}
    </div>`;

  const $ = (s) => el.querySelector(s);
  const titleInput = $('.title-input');
  const fileInput = $('.photo-input');
  // «Guardar» se anima en cuanto la receta tiene nombre.
  const saveBtn = $('[data-act="save"]');
  $('.title-input').addEventListener('input', (e) => {
    const ready = e.target.value.trim().length > 0;
    if (ready && !saveBtn.classList.contains('ready')) pop(saveBtn);
    saveBtn.classList.toggle('ready', ready);
  });
  const ingList = listEditor($('[data-list="ingredients"]'), 'ing', d.ingredients);
  const stepList = listEditor($('[data-list="steps"]'), 'step', d.steps);

  /* --- Rellenar desde una receta escrita (foto con Texto en vivo, escáner o web) --- */
  function pasteRecipe() {
    const { sheet, close } = bottomSheet(`
      <div class="um-head"><span>📋 Receta escrita</span></div>
      <div class="photo-read">
        <button type="button" class="pr-btn main" data-shoot>${ICON.camera}<span><b>Hacer foto</b><small>Y la leo yo</small></span></button>
        <button type="button" class="pr-btn" data-gallery>🖼️<span><b>De la galería</b><small>Una foto que ya tienes</small></span></button>
        <input type="file" accept="image/*" capture="environment" class="pr-cam" hidden>
        <input type="file" accept="image/*" class="pr-gal" hidden>
      </div>
      <p class="pr-note">Lee letra impresa y también a mano. A mano puede fallar alguna palabra: <b>repasa el texto</b> antes de rellenar.</p>
      <div class="pr-progress" hidden><span class="pr-text">Leyendo…</span><span class="pr-bar"><i></i></span></div>
      <textarea class="paste-box" placeholder="…o pega aquí la receta (copiada de una foto, una web o un mensaje)" autocapitalize="sentences"></textarea>
      <div class="rnd-actions">
        <button type="button" class="rnd-again" data-clip>Pegar</button>
        <button type="button" class="rnd-go" data-parse disabled>✨ Rellenar</button>
      </div>`, 'paste-menu');
    const box = sheet.querySelector('.paste-box');
    const fill = sheet.querySelector('[data-parse]');
    const update = () => { fill.disabled = box.value.trim().length < 10; };
    box.addEventListener('input', update);

    // Foto: la cámara directamente o una de la galería; el texto leído va al cuadro para revisarlo.
    const prog = sheet.querySelector('.pr-progress');
    let reading = false;
    async function readPhoto(file) {
      if (!file || reading) return;
      reading = true;
      sheet.querySelectorAll('.pr-btn').forEach((b) => { b.disabled = true; });
      prog.hidden = false;
      const bar = prog.querySelector('i');
      const say = (t, f) => {
        prog.querySelector('.pr-text').textContent = f == null ? t : `${t} ${Math.round(f * 100)} %`;
        prog.classList.toggle('busy', f == null);
        if (f != null) bar.style.width = `${Math.max(4, f * 100)}%`;
      };
      try {
        const text = await readRecipePhoto(file, say);
        if (!text || text.replace(/\s/g, '').length < 10) { toast('No he podido leer texto en la foto'); return; }
        box.value = box.value.trim() ? `${box.value.trim()}\n\n${text}` : text;
        update();
        haptic();
        pop(box);
        toast('Revisa el texto y dale a Rellenar ✨');
      } catch (err) {
        console.error(err);
        toast(navigator.onLine ? 'No se ha podido leer la foto' : 'La primera vez hace falta conexión para preparar el lector');
      } finally {
        reading = false;
        prog.hidden = true;
        sheet.querySelectorAll('.pr-btn').forEach((b) => { b.disabled = false; });
      }
    }
    sheet.querySelectorAll('.pr-cam, .pr-gal').forEach((inp) => inp.addEventListener('change', () => {
      const f = inp.files[0];
      inp.value = '';
      readPhoto(f);
    }));
    sheet.addEventListener('click', async (e) => {
      if (e.target.closest('[data-shoot]')) { haptic(); sheet.querySelector('.pr-cam').click(); return; }
      if (e.target.closest('[data-gallery]')) { haptic(); sheet.querySelector('.pr-gal').click(); return; }
      if (e.target.closest('[data-clip]')) {
        try {
          box.value = await navigator.clipboard.readText();
          update();
          haptic();
        } catch {
          box.focus();
          toast('Mantén el dedo en el cuadro y elige «Pegar»');
        }
        return;
      }
      if (!e.target.closest('[data-parse]')) return;
      const r = parseRecipeText(box.value);
      if (!r.ingredients.length && !r.steps.length) { toast('No encuentro ingredientes ni pasos'); return; }
      const had = ingList.values().length || stepList.values().length;
      close();
      if (had && !(await ask({ title: '¿Cambiar lo que ya hay?', message: 'Los ingredientes y pasos escritos se cambiarán por los de la receta pegada.', ok: 'Cambiar' }))) return;
      applyParsed(r);
    });
  }

  function applyParsed(r) {
    const title = $('.title-input');
    if (r.title && (!title.value.trim() || title.value.trim() === d.title)) { title.value = r.title; title.dispatchEvent(new Event('input', { bubbles: true })); }
    if (r.ingredients.length) ingList.setValues(r.ingredients);
    if (r.steps.length) stepList.setValues(r.steps);
    if (r.time) $('[data-k="time"] input').value = String(r.time);
    if (r.servings) $('[data-k="servings"] input').value = String(r.servings);
    if (r.notes) {
      const notes = $('[data-k="notes"]');
      notes.value = notes.value.trim() ? `${notes.value.trim()}\n${r.notes}` : r.notes;
      notes.dispatchEvent(new Event('input', { bubbles: true }));
    }
    haptic();
    toast('Revísala y dale a Guardar ✨');
    el.querySelector('.scroller').scrollTo({ top: 0, behavior: motionOk() ? 'smooth' : 'auto' });
  }

  function drawPhoto() {
    const box = $('.photo');
    const url = currentPhoto();
    box.style.cssText = catColors(d);
    box.classList.toggle('has', !!url);
    box.innerHTML = url
      ? `<img src="${url}" alt="">
         <div class="photo-actions">
           <button type="button" class="glass-pill" data-act="pick">${ICON.camera}Cambiar</button>
           <button type="button" class="glass-pill" data-act="unpick">${ICON.trash}Quitar</button>
         </div>`
      : `<span class="photo-emoji" aria-hidden="true">${esc(d.emoji)}</span>
         <button type="button" class="glass-pill" data-act="pick">${ICON.camera}Añadir foto</button>`;
  }

  /** Lo que hay escrito ahora mismo. */
  function read() {
    d.title = titleInput.value.trim();
    d.time = parseInt($('[data-k="time"] input').value, 10) || 0;
    d.servings = parseInt($('[data-k="servings"] input').value, 10) || 0;
    d.ingredients = ingList.values();
    d.steps = stepList.values();
    d.notes = $('[data-k="notes"]').value.trim();
    return d;
  }

  const snapshot = () => JSON.stringify(read()) + (photoBlob ? 'p' : '') + (photoRemoved ? 'x' : '');
  drawPhoto();
  const initial = snapshot();
  const dirty = () => snapshot() !== initial;

  function grow(ta) {
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight + 2}px`;
  }
  el.querySelectorAll('.ta').forEach((ta) => ta.addEventListener('input', () => grow(ta)));
  requestAnimationFrame(() => el.querySelectorAll('.ta').forEach(grow));

  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0];
    fileInput.value = '';
    if (!f) return;
    try {
      const blob = await resizeImage(f, 1400);
      if (previewURL) URL.revokeObjectURL(previewURL);
      photoBlob = blob;
      previewURL = URL.createObjectURL(blob);
      photoRemoved = false;
      drawPhoto();
      animate($('.photo img'), [{ opacity: 0, transform: 'scale(1.06)' }, { opacity: 1, transform: 'none' }], { duration: 500 });
    } catch {
      toast('No se ha podido abrir la foto');
    }
  });

  async function cancel() {
    if (saving) return;
    if (dirty() && !(await ask({ title: '¿Descartar los cambios?', message: 'Lo que has escrito no se guardará.', ok: 'Descartar', cancel: 'Seguir editando', danger: true }))) return;
    back();
  }

  async function save() {
    if (saving) return;
    read();
    if (!d.title) {
      haptic();
      shake(titleInput);
      titleInput.focus();
      toast('Ponle un nombre a la receta');
      return;
    }
    saving = true;
    try {
      if (photoBlob) { await savePhoto(d.id, photoBlob); d.hasPhoto = true; d.photoAt = Date.now(); }
      else if (photoRemoved && d.hasPhoto) { await deletePhoto(d.id); d.hasPhoto = false; d.photoAt = 0; }
    } catch (e) {
      console.error(e);
      toast('No se ha podido guardar la foto');
      saving = false;
      return;
    }
    const backup = app.recipes.slice();
    const rec = cleanRecipe({ ...d, updated: Date.now(), created: editing ? d.created : Date.now() });
    if (editing) app.recipes = app.recipes.map((x) => (x.id === rec.id ? rec : x));
    else app.recipes = [...app.recipes, rec];
    if (!persist()) { app.recipes = backup; saving = false; return; }
    haptic();
    toast(editing ? 'Cambios guardados' : 'Receta guardada');
    if (editing) back();
    else replaceRoute(`#/r/${encodeURIComponent(rec.id)}`);
  }

  async function remove() {
    if (!(await ask({ title: `¿Eliminar «${orig.title}»?`, message: 'No se puede deshacer.', ok: 'Eliminar', danger: true }))) return;
    if (orig.hasPhoto) await deletePhoto(orig.id);
    app.recipes = app.recipes.filter((x) => x.id !== orig.id);
    app.checked.delete(orig.id);
    app.servings.delete(orig.id);
    persist();
    haptic();
    toast('Receta eliminada');
    back(0);
  }

  el.addEventListener('click', (e) => {
    const more = e.target.closest('[data-more]');
    if (more) { haptic(); pickEmoji(); return; }
    const emoji = e.target.closest('[data-emoji]');
    if (emoji) {
      d.emoji = emoji.dataset.emoji;
      el.querySelectorAll('.emoji').forEach((b) => b.classList.toggle('on', b === emoji));
      haptic();
      pop(emoji);
      if (!currentPhoto()) drawPhoto();
      return;
    }
    const own = e.target.closest('[data-owner]');
    if (own) {
      d.owner = own.dataset.owner;
      el.querySelectorAll('[data-owner]').forEach((b) => { b.classList.toggle('on', b === own); b.classList.toggle('solid', b === own); });
      haptic();
      return;
    }
    const cat = e.target.closest('[data-category]');
    if (cat) {
      // Se marcan y desmarcan sueltas; «Otro» va sola.
      const c = cat.dataset.category;
      let list = d.categories.includes(c) ? d.categories.filter((x) => x !== c) : [...d.categories, c];
      list = c === 'Otro' && list.includes('Otro') ? ['Otro'] : list.filter((x) => x !== 'Otro');
      if (!list.length) list = ['Otro'];
      d.categories = list;
      d.category = recipeCategories(d)[0];
      el.querySelectorAll('[data-category]').forEach((b) => {
        const on = list.includes(b.dataset.category);
        b.classList.toggle('on', on);
        b.classList.toggle('solid', on);
        b.setAttribute('aria-pressed', on);
      });
      if (list.includes(c)) pop(cat);
      haptic();
      if (!currentPhoto()) drawPhoto();
      return;
    }
    const step = e.target.closest('.num [data-d]');
    if (step) {
      const box = step.closest('.num');
      const input = box.querySelector('input');
      const s = Number(box.dataset.step), min = Number(box.dataset.min);
      const cur = parseInt(input.value, 10) || 0;
      let next = cur + Number(step.dataset.d) * s;
      if (s > 1 && cur % s) next = Number(step.dataset.d) > 0 ? Math.ceil(cur / s) * s : Math.floor(cur / s) * s;
      input.value = String(Math.max(min, next));
      haptic();
      flipNumber(input, input.value, Number(step.dataset.d));
      return;
    }
    const t = e.target.closest('[data-act]');
    if (!t) return;
    switch (t.dataset.act) {
      case 'pick': fileInput.click(); break;
      case 'unpick':
        if (photoBlob) { URL.revokeObjectURL(previewURL); photoBlob = null; previewURL = null; }
        photoRemoved = true;
        drawPhoto();
        break;
      case 'cancel': cancel(); break;
      case 'save': save(); break;
      case 'paste-recipe': haptic(); pasteRecipe(); break;
      case 'delete': remove(); break;
    }
  });

  // En los números solo se pueden escribir cifras.
  el.querySelectorAll('.num input').forEach((i) => i.addEventListener('input', () => { i.value = i.value.replace(/\D/g, '').slice(0, 4); }));
  titleInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); titleInput.blur(); } });

  page.cancel = cancel;
  page.destroy = () => { if (previewURL) URL.revokeObjectURL(previewURL); };
  if (!editing) setTimeout(() => { if (nav.stack.at(-1) === page && !isIOS) titleInput.focus({ preventScroll: true }); }, PAGE_MS);
}

/* =========================================================
 * Ajustes
 * ========================================================= */

const THEME_KEY = 'recetas-theme';

function applyTheme() {
  const t = localStorage.getItem(THEME_KEY) || 'auto';
  const root = document.documentElement;
  if (t === 'auto') delete root.dataset.theme; else root.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.setAttribute('content', dark ? '#0f140e' : '#f3f7ec');
    m.removeAttribute('media');
  });
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

async function exportAll() {
  const recipes = [];
  for (const r of app.recipes) {
    const o = { ...r };
    if (r.hasPhoto) {
      const blob = await PhotoDB.get(r.id).catch(() => null);
      if (blob) o.photo = await blobToDataURL(blob);
    }
    recipes.push(o);
  }
  const json = JSON.stringify({ app: 'recetas', version: 2, exported: new Date().toISOString(), recipes });
  const name = `recetas-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([json], name, { type: 'application/json' });
  if (isIOS && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: APP_NAME }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Copia descargada');
}

async function importFile(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast('El archivo no es válido'); return false; }
  const list = Array.isArray(data) ? data : data && data.recipes;
  if (!Array.isArray(list)) { toast('El archivo no es válido'); return false; }
  let added = 0, updated = 0;
  for (const o of list) {
    if (!o || !String(o.title || '').trim()) continue;
    const r = cleanRecipe(o);
    const photo = typeof o.photo === 'string' && o.photo.startsWith('data:image/') ? o.photo : null;
    r.hasPhoto = false;
    if (photo) {
      try { await savePhoto(r.id, dataURLToBlob(photo)); r.hasPhoto = true; r.photoAt = Date.now(); } catch (e) { console.warn(e); }
    } else if (o.hasPhoto && photoURLs.has(r.id)) r.hasPhoto = true;
    const i = app.recipes.findIndex((x) => x.id === r.id);
    if (i >= 0) { app.recipes[i] = r; updated++; } else { app.recipes.push(r); added++; }
  }
  persist();
  toast(`${plural(added, 'nueva', 'nuevas')} · ${plural(updated, 'actualizada', 'actualizadas')}`);
  return true;
}

/* ---------- Recetario compartido ---------- */

const SYNC_STATES = {
  conectado: ['#5aa83a', 'Conectado', 'Los cambios llegan a los demás iPhones al momento.'],
  conectando: ['#e0a43c', 'Conectando…', 'Se usan las recetas guardadas en este iPhone.'],
  'sin-conexion': ['#9aa6b2', 'Sin conexión', 'Puedes seguir usándola: lo que cambies se enviará al volver la conexión.'],
  error: ['#d0453a', 'No se puede conectar', 'Revisa la conexión. Si sigue, revisa la configuración de Firebase.'],
  'sin-familia': ['#e0a43c', 'Falta el código', 'Pídeselo a alguien de la familia y pégalo aquí. Solo hace falta una vez.'],
  'codigo-cambiado': ['#e0a43c', 'El código ha cambiado', 'Tus recetas siguen aquí. Pega el código nuevo para volver a compartirlas.'],
  'sin-permiso': ['#d0453a', 'Sin permiso', 'Firebase no deja entrar: revisa las reglas y el acceso anónimo.'],
};

function familyHTML() {
  const head = '<div class="group-label">☁️ Recetario de la familia</div>';
  if (!Sync.configured) {
    return `${head}<div class="group"><div class="row static"><span class="row-ico" style="--c:#9aa6b2">${ICON.users}</span><span class="row-text">Ahora las recetas están solo en este dispositivo. Para compartirlas entre los iPhones falta conectar Firebase.</span></div></div>`;
  }
  const [color, label, help] = SYNC_STATES[Sync.status] || ['#9aa6b2', 'Conectando…', ''];
  const row = (act, c, icon, text, small) => `<button type="button" class="row" data-act="${act}"><span class="row-ico" style="--c:${c}">${icon}</span><span class="row-text">${text}<small>${small}</small></span>${ICON.chevron}</button>`;
  const jorge = currentUser()?.id === 'jorge';
  const rows = [];
  if (Sync.onOldCode && jorge && Sync.status !== 'codigo-cambiado') rows.push(row('family-new', '#3f8f4f', ICON.sparkles, 'Crear el código nuevo', 'Protege las recetas. Hazlo solo en un iPhone'));
  if (Sync.needsCode) rows.push(row('family-join', '#3c7fb8', ICON.download, 'Pegar el código', 'El que te haya enviado la familia'));
  else rows.push(row('family-share', '#3f8f4f', ICON.share, 'Enviar el código', 'Solo a la familia: es la llave de las recetas'));
  if (Sync.hasOld) rows.push(row('family-empty', '#d0453a', ICON.trash, 'Vaciar el recetario antiguo', 'Cuando los tres veáis todas las recetas'));
  const count = Sync.needsCode && !Sync.onOldCode
    ? 'Las recetas de la familia aparecerán al pegarlo'
    : `${plural(app.recipes.length, 'receta compartida', 'recetas compartidas')} entre Mamá, Jorge y Lorena`;
  const warn = Sync.onOldCode && Sync.status !== 'codigo-cambiado' ? 'Este iPhone usa todavía el código antiguo, que no es seguro. ' : '';
  return `${head}<div class="group">
      <div class="row static sync-row"><span class="sync-dot ${Sync.status === 'conectando' ? 'pulse' : ''}" style="--c:${color}"></span><span class="row-text"><b>${label}</b><small>${count}</small></span></div>
      ${rows.join('')}
    </div>
    <p class="group-foot">${warn}${esc(help)} Las favoritas son de cada persona.</p>`;
}

/** En el inicio, mientras falte el código nuevo. */
function familyHintHTML() {
  if (!Sync.needsCode) return '';
  const create = Sync.onOldCode && Sync.status !== 'codigo-cambiado' && currentUser()?.id === 'jorge';
  return `
    <button type="button" class="hint-card family-hint" data-act="family">
      <span class="hint-ico">${ICON.users}</span>
      <span class="hint-text"><strong>${create ? 'Protege vuestras recetas' : 'Falta el código de la familia'}</strong>${create ? 'Crea el código nuevo en Ajustes.' : 'Pégalo en Ajustes para compartir las recetas.'}</span>
    </button>`;
}

async function shareFamilyCode() {
  const text = `Código de «${APP_NAME}»: ${Sync.code} \nEn la app: Ajustes › Pegar el código. No lo compartas con nadie más.`;
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
    await navigator.clipboard.writeText(text);
    toast('Código copiado');
  } catch (e) {
    if (e?.name !== 'AbortError') await ask({ title: 'Código del recetario', message: Sync.code, ok: 'Hecho', cancel: 'Cerrar' });
  }
}

let familyBusy = false;
async function familyAction(act) {
  if (familyBusy) return;
  familyBusy = true;
  try {
    if (act === 'family-share') await shareFamilyCode();
    if (act === 'family-join') {
      const text = await ask({ title: 'Pega el código', message: 'Puedes pegar el mensaje entero.', ok: 'Entrar', input: { placeholder: 'ABCDE-FGHJK-…' } });
      if (!text) return;
      toast((await Sync.join(text)) ? 'Ya compartes las recetas' : 'Ese código no es correcto');
    }
    if (act === 'family-new') {
      if (Sync.status !== 'conectado') { toast('Espera a que ponga «Conectado»'); return; }
      if (!(await ask({ title: '¿Crear el código nuevo?', message: 'Se copiarán todas las recetas y fotos. Hazlo solo en este iPhone y no cierres la app hasta que termine.', ok: 'Crear' }))) return;
      toast('Copiando las recetas…');
      await Sync.moveToNewCode((n, total) => { if (n === total || n % 5 === 0) toast(`Copiando ${n} de ${total}…`); });
      if (await ask({ title: 'Código creado', message: 'Envíaselo ahora a Mamá y a Lorena, y guárdalo tú también en un sitio seguro.', ok: 'Enviar', cancel: 'Luego' })) await shareFamilyCode();
    }
    if (act === 'family-empty') {
      if (Sync.status !== 'conectado') { toast('Espera a que ponga «Conectado»'); return; }
      if (!(await ask({ title: '¿Vaciar el recetario antiguo?', message: 'Hazlo solo si Mamá y Lorena ya han pegado el código y ven todas las recetas. No se puede deshacer.', ok: 'Vaciar', danger: true }))) return;
      toast('Vaciando…');
      await Sync.emptyOld();
      toast('El código antiguo ya no sirve');
    }
  } catch (e) {
    console.warn(e);
    toast('No se ha podido. Revisa la conexión y prueba otra vez');
  } finally {
    familyBusy = false;
    nav.stack.forEach((p) => p.refresh?.());
  }
}

/** Algo ha cambiado desde otro iPhone: se repintan las pantallas abiertas. */
function refreshAll() {
  const gone = nav.stack.some((p) => p.route.id && !getRecipe(p.route.id));
  if (gone) { replaceRoute('#/'); toast('Esa receta se ha borrado en otro iPhone'); }
  nav.stack.forEach((p) => { if (!p.route.id || getRecipe(p.route.id)) p.refresh?.(); });
}

/* ---------- Despensa: todos los dibujos de ingredientes ---------- */

function PantryPage(page) {
  const el = page.el;
  const groups = GROUPS.map((g) => [g, INGREDIENTS.filter((it) => it[2] === g)]).filter(([, l]) => l.length);
  el.innerHTML = `
    <div class="scroller">
      <header class="large-head sub">
        <p class="eyebrow">${INGREDIENTS.length} ingredientes dibujados</p>
        <div class="title-row"><h1 class="large-title">Despensa</h1></div>
      </header>
      <label class="try">
        <span class="try-ico">${ingredientIconHTML('')}</span>
        <input class="try-input" type="text" autocomplete="off" enterkeyhint="done" placeholder="Prueba: «2 dientes de ajo»" aria-label="Probar un ingrediente">
        <span class="try-name"></span>
      </label>
      <div class="try-sug nv-sug" hidden></div>
      ${groups.map(([g, list]) => `
        <div class="group-label">${esc(g)}</div>
        <div class="pantry">${list.map(([k, name]) => `<div class="pantry-item" data-k="${k}"><span class="ing-img">${ingredientSVG(k)}</span><span class="pantry-name">${esc(name)}</span></div>`).join('')}</div>`).join('')}
      <p class="group-foot center">Dibujos hechos para ${esc(APP_NAME)}. Si un ingrediente no tiene el suyo, sale el cuenco 🥣.</p>
    </div>
    <header class="d-bar sub-bar">
      <div class="d-bar-bg"></div>
      <button type="button" class="glass-btn" data-act="back" aria-label="Volver">${ICON.back}</button>
      <div class="d-bar-title">Despensa</div>
      <span class="glass-btn ghost" aria-hidden="true"></span>
    </header>`;

  const input = el.querySelector('.try-input');
  const ico = el.querySelector('.try-ico');
  const name = el.querySelector('.try-name');
  const sugBox = el.querySelector('.try-sug');
  const catalogNames = INGREDIENTS.map((it) => it[1]);
  function showSug() {
    const { name: typed } = splitIngredient(input.value);
    const list = suggestIngredients(typed, catalogNames, 8);
    sugBox.hidden = !list.length;
    sugBox.innerHTML = list.map((n) => `<button type="button" class="sug" data-try="${esc(n)}">${ingredientIconHTML(n)}<span>${esc(n)}</span></button>`).join('');
  }
  input.addEventListener('input', showSug);
  sugBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-try]');
    if (!b) return;
    const { prefix } = splitIngredient(input.value);
    input.value = prefix + (prefix ? lowerFirst(b.dataset.try) : b.dataset.try);
    input.dispatchEvent(new Event('input'));
    sugBox.hidden = true;
    haptic();
    input.blur();
    const hit = el.querySelector('.pantry-item.hit');
    if (hit) { hit.scrollIntoView({ block: 'center', behavior: motionOk() ? 'smooth' : 'auto' }); setTimeout(() => pop(hit.querySelector('.ing-img')), 350); }
  });
  input.addEventListener('input', () => {
    const k = ingredientKey(input.value);
    const html = ingredientIconHTML(input.value);
    if (ico.innerHTML !== html) { ico.innerHTML = html; if (input.value.trim()) pop(ico); }
    name.textContent = input.value.trim() ? (ING_BY_KEY.get(k)?.[1] || 'Sin dibujo') : '';
    el.querySelectorAll('.pantry-item.hit').forEach((x) => x.classList.remove('hit'));
    el.querySelector(`.pantry-item[data-k="${k}"]`)?.classList.add('hit');
  });
  const scroller = el.querySelector('.scroller');
  const bar = el.querySelector('.d-bar');
  scroller.addEventListener('scroll', () => bar.classList.toggle('solid', scroller.scrollTop > 40), { passive: true });
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="back"]')) { haptic(); back(); return; }
    const item = e.target.closest('.pantry-item');
    if (item) { haptic(); pop(item.querySelector('.ing-img')); }
  });
  page.entered = () => stagger(el.querySelectorAll('.pantry-item'), 12, 40);
}

/* =========================================================
 * Mi nevera: con lo que tienes, qué receta se le parece más
 * ========================================================= */

const FRIDGE_KEY = 'recetas-nevera';
/** Lo que casi siempre hay en casa: si se marca, no cuenta como que falte. */
const BASIC_KEYS = new Set(['sal', 'aceite', 'agua', 'pimienta']);
const stemOf = (w) => (w.length > 4 ? w.replace(/(es|s)$/, '') : w.replace(/s$/, ''));

function loadFridge() {
  try {
    const v = JSON.parse(localStorage.getItem(FRIDGE_KEY)) || {};
    const items = Array.isArray(v.items) ? v.items.filter((x) => typeof x === 'string') : [];
    return { items: [...new Map(items.map((x) => [ingredientId(x), x])).values()], basics: v.basics !== false };
  } catch { return { items: [], basics: true }; }
}

/** Cada ingrediente de la receta, con su nombre y su dibujo. */
function recipeParts(r) {
  return r.ingredients.map((line) => {
    const name = (parseIngredientLine(line).name || line).trim();
    const base = baseIngredient(name);
    // «huevos cocidos» tiene otro dibujo, pero para la nevera son huevos.
    return { line, name, key: ingredientKey(base === name ? line : base), fold: foldText(name) };
  });
}

/** ¿Lo que tengo («patatas») sirve para este ingrediente («700 g de patatas nuevas»)? */
function haveCovers(have, part) {
  if (have.key !== ICON_DEFAULT && have.key === part.key) return true;
  const words = part.fold.split(/[^a-zñ]+/).filter(Boolean).map(stemOf);
  return have.words.length > 0 && have.words.every((w) => words.some((x) => x === w || (w.length > 3 && x.startsWith(w))));
}

/** Las recetas que llevan algo de lo que tengo, de la que más se parece a la que menos. */
function rankByFridge(items, basics) {
  const have = items.map(baseIngredient).map((t) => ({ key: ingredientKey(t), words: foldText(t).split(/[^a-zñ]+/).filter((w) => w.length > 1 && !/^(de|del|la|el|los|las|con|y)$/.test(w)).map(stemOf) }));
  return app.recipes.map((r) => {
    const parts = recipeParts(r).filter((x) => !(basics && BASIC_KEYS.has(x.key)));
    const got = parts.filter((x) => have.some((h) => haveCovers(h, x)));
    const missing = parts.filter((x) => !got.includes(x));
    return { r, total: parts.length, got: got.length, missing, pct: parts.length ? got.length / parts.length : 0 };
  })
    .filter((x) => x.got > 0)
    .sort((a, b) => b.pct - a.pct || a.missing.length - b.missing.length || b.got - a.got || a.r.title.localeCompare(b.r.title, 'es'));
}

/** Los ingredientes que más salen en las recetas (para añadir con un toque). */
function commonIngredients(skip, max = 10) {
  const count = new Map();
  for (const r of app.recipes) {
    for (const x of recipeParts(r)) {
      const label = ingredientLabel(upperFirst(x.name));
      if (BASIC_KEYS.has(x.key) || label.length > 22) continue;
      const k = x.key === ICON_DEFAULT ? x.fold : x.key;
      const e = count.get(k) || { n: 0, name: label };
      e.n++;
      count.set(k, e);
    }
  }
  const taken = new Set(skip.map(baseIngredient).map((t) => { const k = ingredientKey(t); return k === ICON_DEFAULT ? foldText(t) : k; }));
  return [...count.entries()].filter(([k]) => !taken.has(k)).sort((a, b) => b[1].n - a[1].n).slice(0, max).map(([, e]) => e.name);
}

function FridgePage(page) {
  const el = page.el;
  const st = loadFridge();
  const save = () => localStorage.setItem(FRIDGE_KEY, JSON.stringify(st));
  const ownNames = () => [...new Set(app.recipes.flatMap((r) => recipeParts(r).map((x) => upperFirst(x.name))))];

  el.innerHTML = `
    <div class="scroller">
      <header class="large-head"><p class="eyebrow">${esc(APP_NAME)}</p><div class="title-row"><h1 class="large-title">Mi nevera</h1></div>
        <p class="nv-sub">Dime qué tienes y te digo qué puedes cocinar</p></header>
      <div class="nv-box">
        <div class="nv-chips"></div>
        <input class="nv-input" type="text" placeholder="Añade lo que tienes…" autocomplete="off" autocapitalize="sentences" enterkeyhint="done" aria-label="Añadir ingrediente">
      </div>
      <div class="nv-sug" hidden></div>
      <div class="nv-opts">
        <button type="button" class="nv-basic" data-basics><span class="nv-tick">${ICON.check}</span>Tengo sal, aceite, agua y pimienta</button>
        <button type="button" class="nv-clear" data-clear>Vaciar</button>
      </div>
      <div class="nv-results"></div>
    </div>
    ${tabBarHTML('nevera')}`;

  const input = el.querySelector('.nv-input');
  const chipsBox = el.querySelector('.nv-chips');
  const sugBox = el.querySelector('.nv-sug');

  function chipsHTML() {
    chipsBox.innerHTML = st.items.map((t, i) => `<button type="button" class="nv-chip" data-del="${i}" aria-label="Quitar ${esc(t)}">${ingredientIconHTML(t)}<span>${esc(t)}</span><i aria-hidden="true">×</i></button>`).join('');
    el.querySelector('[data-basics]').classList.toggle('on', st.basics);
    el.querySelector('[data-clear]').hidden = !st.items.length;
    input.placeholder = st.items.length ? 'Añade más…' : 'Añade lo que tienes…';
  }

  function quickHTML(title) {
    const list = commonIngredients(st.items, 10);
    return list.length ? `<p class="nv-quick-t">${title}</p><div class="nv-quick">${list.map((n) => `<button type="button" class="nv-q" data-add="${esc(n)}">${ingredientIconHTML(n)}<span>${esc(n)}</span><b>+</b></button>`).join('')}</div>` : '';
  }

  function missingHTML(m) {
    if (!m.missing.length) return '<span class="nv-all">🎉 ¡Lo tienes todo!</span>';
    const shown = m.missing.slice(0, 4);
    return `<span class="nv-miss-t">Te falta</span>${shown.map((x) => `<span class="nv-miss">${ingredientIconHTML(x.line)}${esc(lowerFirst(x.name))}</span>`).join('')}${m.missing.length > shown.length ? `<span class="nv-miss more">+${m.missing.length - shown.length}</span>` : ''}`;
  }

  function renderResults() {
    const box = el.querySelector('.nv-results');
    if (!st.items.length) {
      box.innerHTML = `
        <div class="nv-empty">
          <div class="nv-fridge" aria-hidden="true"><span>🧊</span><span>🥚</span><span>🧀</span><span>🥕</span></div>
          <strong>¿Qué hay en tu cocina?</strong>
          <p>Escribe los ingredientes que tienes y te enseño la receta que más se parece, con lo que te falta.</p>
        </div>
        ${quickHTML('Lo que más sale en tus recetas')}`;
      return;
    }
    const ranked = rankByFridge(st.items, st.basics);
    if (!ranked.length) {
      box.innerHTML = `<div class="nv-empty small"><strong>Ninguna receta lleva eso 🤔</strong><p>Prueba a añadir algo más.</p></div>${quickHTML('Lo que más sale en tus recetas')}`;
      return;
    }
    const [best, ...rest] = ranked;
    const pct = (m) => Math.round(m.pct * 100);
    box.innerHTML = `
      <p class="sec-label nv-label">${best.missing.length ? 'La que más se parece' : '¡Puedes hacerla ya!'}</p>
      <button type="button" class="nv-best" data-open="${esc(best.r.id)}" style="${catColors(best.r)}">
        <span class="nv-best-media">${mediaHTML(best.r, 'nv-best-e')}
          <span class="nv-ring" style="--p:${pct(best)}"><b>${pct(best)}%</b></span></span>
        <span class="nv-best-body">
          <span class="nv-best-title">${esc(best.r.title)}</span>
          <span class="nv-count">Tienes <b>${best.got} de ${best.total}</b> ingredientes${st.basics ? ' (sin contar lo básico)' : ''}</span>
          <span class="nv-missing">${missingHTML(best)}</span>
        </span>
      </button>
      ${rest.length ? `<p class="sec-label nv-label">También podrías hacer <span>${rest.length}</span></p>
      <div class="nv-list">${rest.map((m) => `
        <button type="button" class="nv-row" data-open="${esc(m.r.id)}">
          <span class="nv-thumb" style="${catColors(m.r)}">${mediaHTML(m.r, 'nv-thumb-e')}</span>
          <span class="nv-row-body">
            <span class="nv-row-title">${esc(m.r.title)}</span>
            <span class="nv-bar"><i style="--p:${pct(m)}%"></i></span>
            <span class="nv-row-meta">${m.got} de ${m.total}${m.missing.length ? ` · falta ${esc(m.missing.slice(0, 3).map((x) => lowerFirst(x.name)).join(', '))}${m.missing.length > 3 ? '…' : ''}` : ' · ¡lo tienes todo!'}</span>
          </span>
          <span class="nv-pct">${pct(m)}%</span>
        </button>`).join('')}</div>` : ''}
      ${quickHTML('¿Tienes algo más?')}`;
    stagger([...box.querySelectorAll('.nv-best, .nv-row')], 45, 10);
  }

  function refresh() { chipsHTML(); renderResults(); }
  page.refresh = refresh;

  function add(text) {
    const parts = String(text).split(/[,;\n]+|\s+y\s+/).map((t) => upperFirst(t.trim().replace(/\.$/, ''))).filter((t) => t.length > 1);
    let added = 0;
    for (const t of parts) {
      if (st.items.some((x) => ingredientId(x) === ingredientId(t))) continue;
      st.items.push(t);
      added++;
    }
    input.value = '';
    showSug();
    if (!added) return;
    save();
    haptic();
    refresh();
    const last = chipsBox.lastElementChild;
    if (last) pop(last);
  }

  function showSug() {
    const list = suggestIngredients(input.value, ownNames(), 6).filter((n) => !st.items.some((x) => ingredientId(x) === ingredientId(n)));
    sugBox.hidden = !list.length;
    sugBox.innerHTML = list.map((n) => `<button type="button" class="sug" data-add="${esc(n)}">${ingredientIconHTML(n)}<span>${esc(n)}</span></button>`).join('');
  }

  input.addEventListener('input', () => {
    if (/[,;]/.test(input.value)) { add(input.value); return; }
    showSug();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); if (input.value.trim()) add(input.value); else input.blur(); }
    if (e.key === 'Backspace' && !input.value && st.items.length) { st.items.pop(); save(); refresh(); }
  });
  input.addEventListener('paste', (e) => {
    const t = e.clipboardData?.getData('text') || '';
    if (/[\n,;]/.test(t)) { e.preventDefault(); add(t); }
  });

  el.addEventListener('click', async (e) => {
    const t = e.target;
    const addBtn = t.closest('[data-add]');
    if (addBtn) { add(addBtn.dataset.add); if (addBtn.classList.contains('sug')) input.focus(); return; }
    const del = t.closest('[data-del]');
    if (del) {
      const i = Number(del.dataset.del);
      haptic();
      await animate(del, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.6)' }], { duration: 160, fill: 'forwards' });
      st.items.splice(i, 1);
      save();
      refresh();
      return;
    }
    if (t.closest('[data-basics]')) { st.basics = !st.basics; save(); haptic(); refresh(); return; }
    if (t.closest('[data-clear]')) { st.items = []; save(); haptic(); refresh(); return; }
    const open = t.closest('[data-open]');
    if (open) { haptic(); go(`#/r/${encodeURIComponent(open.dataset.open)}`); return; }
    if (t.closest('.nv-box')) input.focus();
  });

  refresh();
}

function SettingsPage(page) {
  const el = page.el;
  const themes = [['auto', 'Automática'], ['light', 'Clara'], ['dark', 'Oscura']];

  function render() {
    const total = app.recipes.length;
    const favs = app.recipes.filter((r) => r.favorite).length;
    const cooked = app.recipes.reduce((s, r) => s + r.cooked, 0);
    const theme = localStorage.getItem(THEME_KEY) || 'auto';
    const me = currentUser();
    const y = el.querySelector('.scroller')?.scrollTop || 0;
    el.innerHTML = `
      <div class="scroller">
        <header class="large-head"><p class="eyebrow">${esc(APP_NAME)}</p><div class="title-row"><h1 class="large-title">Ajustes</h1></div></header>

        <div class="stats">
          <div class="stat"><i>📖</i><b>${total}</b><span>${total === 1 ? 'receta' : 'recetas'}</span></div>
          <div class="stat"><i>💛</i><b>${favs}</b><span>${favs === 1 ? 'favorita' : 'favoritas'}</span></div>
          <div class="stat"><i>🔥</i><b>${cooked}</b><span>${cooked === 1 ? 'vez cocinada' : 'veces cocinadas'}</span></div>
        </div>

        <div class="group-label">👤 ¿Quién eres?</div>
        <div class="group users">
          ${USERS.map((u) => {
            const mine = app.recipes.filter((r) => r.owner === u.id).length;
            const on = me?.id === u.id;
            return `<button type="button" class="row ${on ? 'on' : ''}" data-user="${u.id}" role="radio" aria-checked="${on}">${avatarHTML(u.id, 'row-av')}<span class="row-text">${esc(u.name)}<small>${plural(mine, 'receta', 'recetas')}</small></span>${on ? `<span class="row-check">${ICON.check}</span>` : ''}</button>`;
          }).join('')}
        </div>
        <p class="group-foot">Sin contraseña: elige quién usa este iPhone. Las recetas que añadas saldrán con tu nombre.</p>

        <div class="group-label">🥕 Ingredientes</div>
        <div class="group">
          <button type="button" class="row" data-act="pantry"><span class="row-ico pantry-ico">${ingredientSVG('zanahoria')}</span><span class="row-text">Despensa<small>Los ${INGREDIENTS.length} dibujos de ingredientes</small></span>${ICON.chevron}</button>
        </div>

        <div class="group-label">🎨 Apariencia</div>
        <div class="segmented" role="radiogroup" aria-label="Apariencia">
          <span class="seg-pill" aria-hidden="true"></span>
          ${themes.map(([k, l]) => `<button type="button" role="radio" class="seg ${theme === k ? 'on' : ''}" data-theme="${k}" aria-checked="${theme === k}">${l}</button>`).join('')}
        </div>

        ${familyHTML()}

        <div class="group-label">💾 Copia de seguridad</div>
        <div class="group">
          <button type="button" class="row" data-act="export"><span class="row-ico" style="--c:#3f8f4f">${ICON.upload}</span><span class="row-text">Exportar recetas</span>${ICON.chevron}</button>
          <button type="button" class="row" data-act="import"><span class="row-ico" style="--c:#3c7fb8">${ICON.download}</span><span class="row-text">Importar copia</span>${ICON.chevron}</button>
        </div>
        <p class="group-foot">${Sync.code ? 'Una copia en un archivo, por si acaso. Guárdala en Archivos o iCloud.' : 'Las recetas y las fotos se guardan solo en este dispositivo. Exporta una copia de vez en cuando y guárdala en Archivos o iCloud.'}</p>

        ${standalone ? '' : `
        <div class="group-label">📱 En el iPhone</div>
        <div class="group">
          <div class="row static"><span class="row-ico" style="--c:#e08a3c">${ICON.share}</span><span class="row-text">Ábrela en Safari, pulsa <b>Compartir</b> y luego <b>Añadir a pantalla de inicio</b>.</span></div>
        </div>`}

        <p class="version">${esc(APP_NAME)} · versión ${APP_VERSION}</p>
        <input type="file" accept="application/json,.json" class="import-input" hidden>
      </div>
      ${tabBarHTML('ajustes')}`;
    el.querySelector('.scroller').scrollTop = y;
    el.querySelector('.import-input').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f && (await importFile(f))) render();
    });
    requestAnimationFrame(() => placeSegPill(false));
  }

  function placeSegPill(smooth) {
    const on = el.querySelector('.seg.on');
    const pill = el.querySelector('.seg-pill');
    if (!on || !pill) return;
    pill.classList.toggle('instant', !smooth);
    pill.style.width = `${on.offsetWidth}px`;
    pill.style.transform = `translateX(${on.offsetLeft - 3}px)`;
  }

  el.addEventListener('click', async (e) => {
    const seg = e.target.closest('.seg[data-theme]');
    if (seg) {
      localStorage.setItem(THEME_KEY, seg.dataset.theme);
      el.querySelectorAll('.seg').forEach((s) => { s.classList.toggle('on', s === seg); s.setAttribute('aria-checked', String(s === seg)); });
      placeSegPill(true);
      haptic();
      applyTheme();
      return;
    }
    const who = e.target.closest('[data-user]');
    if (who) {
      if (who.dataset.user === currentUser()?.id) return;
      localStorage.setItem(USER_KEY, who.dataset.user);
      haptic();
      render();
      const av = el.querySelector(`[data-user="${who.dataset.user}"] .avatar`);
      if (av) { pop(av); sparkle(av); }
      toast(`Hola, ${ownerName(who.dataset.user)} 👋`);
      return;
    }
    const t = e.target.closest('[data-act]');
    if (!t) return;
    switch (t.dataset.act) {
      case 'pantry': haptic(); go('#/despensa'); break;
      case 'family-new': case 'family-join': case 'family-share': case 'family-empty': haptic(); familyAction(t.dataset.act); break;
      case 'export':
        if (!app.recipes.length) { toast('No hay recetas que exportar'); return; }
        try { await exportAll(); } catch (err) { console.error(err); toast('No se ha podido exportar'); }
        break;
      case 'import': el.querySelector('.import-input').click(); break;
    }
  });

  render();
  page.refresh = render;
  const offStatus = Sync.onStatus(() => render());
  page.destroy = () => offStatus();
}

/* =========================================================
 * Temporizadores
 * Se guardan con su hora de fin, así que siguen bien aunque la app se cierre.
 * ========================================================= */

const TIMERS_KEY = 'recetas-timers';
const timers = { list: [], el: null, interval: 0 };
let audioCtx = null;
const RING_TIMES = 10; // veces que vuelve a sonar si no se quita (cada 6 s: un minuto)

/**
 * Prepara el sonido. Safari solo deja sonar algo si antes se ha tocado la pantalla,
 * así que se llama al poner un temporizador (y en cada toque mientras haya alguno pendiente).
 * Mientras está encendido, el iPhone cree que la app reproduce audio (icono de sonido en la isla),
 * pero es lo que deja que el temporizador suene con la app en segundo plano. Por eso se apaga
 * con releaseAudio() en cuanto no queda ninguno por sonar.
 */
function unlockAudio() {
  try {
    // iOS 17+: que suene aunque el iPhone esté en silencio, como un temporizador de verdad.
    if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback';
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
    // Un sonido vacío dentro del toque termina de desbloquearlo en iOS.
    const b = audioCtx.createBuffer(1, 1, 22050);
    const src = audioCtx.createBufferSource();
    src.buffer = b;
    src.connect(audioCtx.destination);
    src.start(0);
  } catch { /* sin sonido */ }
}

/** ¿Hay algún temporizador en marcha o sonando? (2 s de margen para que acabe el último pitido) */
const audioNeeded = () => timers.list.some((t) => !t.done || t.rings < RING_TIMES || Date.now() - t.lastRing < 2000);

/** Apaga el sonido del todo. Hay que quitar también «playback»: si no, iOS deja la sesión de audio abierta. */
function releaseAudio() {
  if (!audioCtx) return;
  const ctx = audioCtx;
  audioCtx = null;
  try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch { /* no disponible */ }
  ctx.close().catch(() => {});
}

/** Pitido de temporizador de cocina: «pi-pi-pi  pi-pi-pi». */
function beep() {
  navigator.vibrate?.([200, 100, 200, 100, 200]);
  if (!audioCtx) return;
  if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
  const t0 = audioCtx.currentTime + 0.02;
  const out = audioCtx.createGain();
  out.gain.value = 0.6;
  out.connect(audioCtx.destination);
  [0, 0.16, 0.32, 0.7, 0.86, 1.02].forEach((d) => {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'square';
    o.frequency.value = 2900; // el tono agudo típico de los temporizadores
    g.gain.setValueAtTime(0.0001, t0 + d);
    g.gain.exponentialRampToValueAtTime(0.5, t0 + d + 0.008);
    g.gain.setValueAtTime(0.5, t0 + d + 0.09);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.11);
    o.connect(g).connect(out);
    o.start(t0 + d);
    o.stop(t0 + d + 0.12);
  });
}

// Con un temporizador pendiente, cualquier toque deja el sonido preparado (por si la app se recargó).
document.addEventListener('pointerdown', () => { if (audioNeeded() && audioCtx?.state !== 'running') unlockAudio(); }, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { audioCtx?.resume().catch(() => {}); tickTimers(); }
});

function saveTimers() {
  localStorage.setItem(TIMERS_KEY, JSON.stringify(timers.list.map(({ id, label, end, total, done }) => ({ id, label, end, total, done }))));
}

function loadTimers() {
  try { timers.list = JSON.parse(localStorage.getItem(TIMERS_KEY) || '[]'); } catch { timers.list = []; }
  // Los que ya sonaron antes de cerrar la app no vuelven a sonar al abrirla.
  timers.list.forEach((t) => { t.rings = t.done ? RING_TIMES : 0; t.lastRing = 0; });
  renderTimers();
}

function startTimer(seconds, label) {
  unlockAudio();
  haptic();
  timers.list.push({ id: uid(), label, end: Date.now() + seconds * 1000, total: seconds, done: false, rings: 0, lastRing: 0 });
  saveTimers();
  renderTimers(true);
  toast(`Temporizador de ${fmtDuration(seconds)} en marcha`);
}

function timerChipsHTML(text, label) {
  return findTimers(text).map((s) =>
    `<button type="button" class="timer-chip" data-timer="${s}" data-label="${esc(label)}">${ICON.timer}${fmtDuration(s)}</button>`).join('');
}

/** En el modo cocina: un botón grande por tiempo del paso, que luego enseña la cuenta atrás. */
function cookTimerHTML(text, label) {
  return findTimers(text).map((s) => `
    <button type="button" class="cook-timer" data-timer="${s}" data-label="${esc(label)}">
      <span class="ct-ico">${ICON.timer}</span>
      <span class="ct-text"><b>Iniciar temporizador</b><small>${fmtDuration(s)}</small></span>
      <span class="ct-go">${ICON.play}</span>
    </button>`).join('');
}

/** El temporizador (en marcha o ya sonando) que corresponde a un botón del modo cocina. */
const timerFor = (btn) => timers.list.find((t) => t.label === btn.dataset.label && t.total === Number(btn.dataset.timer));

/** Pone al día los botones del modo cocina: sin empezar, en marcha (con lo que queda) o ¡tiempo! */
function syncCookTimers(now = Date.now()) {
  document.querySelectorAll('.cook-timer').forEach((btn) => {
    const t = timerFor(btn);
    const state = !t ? 'idle' : t.done ? 'done' : 'running';
    if (btn.dataset.state !== state) {
      btn.dataset.state = state;
      btn.querySelector('b').textContent = state === 'idle' ? 'Iniciar temporizador' : state === 'running' ? 'En marcha' : '¡Tiempo!';
      btn.querySelector('.ct-go').innerHTML = state === 'idle' ? ICON.play : ICON.close;
      btn.setAttribute('aria-label', state === 'idle' ? `Iniciar temporizador de ${fmtDuration(Number(btn.dataset.timer))}` : 'Quitar temporizador');
    }
    btn.querySelector('small').textContent = state === 'idle' ? fmtDuration(Number(btn.dataset.timer)) : state === 'running' ? `Quedan ${fmtClock(t.end - now)}` : 'Toca para pararlo';
    if (state === 'running') btn.style.setProperty('--p', `${Math.min(100, (1 - (t.end - now) / (t.total * 1000)) * 100)}%`);
    else btn.style.removeProperty('--p');
  });
}

const RING = 2 * Math.PI * 15;

function renderTimers(animateLast = false) {
  if (!timers.list.length) {
    if (timers.el) {
      const box = timers.el;
      timers.el = null;
      animate(box, [{ opacity: 1 }, { opacity: 0, transform: 'translate(-50%, -20px) scale(.9)' }], { duration: 250, fill: 'forwards' }).then(() => box.remove());
    }
    clearInterval(timers.interval);
    timers.interval = 0;
    releaseAudio();
    syncCookTimers();
    return;
  }
  if (!timers.el) {
    timers.el = document.createElement('div');
    timers.el.className = 'timers';
    $app.append(timers.el);
    timers.el.addEventListener('click', (e) => {
      const item = e.target.closest('.timer');
      if (!item) return;
      const t = timers.list.find((x) => x.id === item.dataset.id);
      if (!t) return;
      if (e.target.closest('[data-x]') || t.done) {
        timers.list = timers.list.filter((x) => x !== t);
        saveTimers();
        renderTimers();
      }
    });
  }
  timers.el.innerHTML = timers.list.map((t) => `
    <div class="timer" data-id="${t.id}">
      <svg class="ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" class="ring-bg"/><circle cx="18" cy="18" r="15" class="ring-fg" stroke-dasharray="${RING}" stroke-dashoffset="0"/></svg>
      <div class="timer-txt"><b class="timer-left"></b><small>${esc(t.label)}</small></div>
      <button type="button" class="timer-x" data-x aria-label="Quitar temporizador">${ICON.close}</button>
    </div>`).join('');
  if (animateLast) {
    const last = timers.el.lastElementChild;
    animate(last, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.2,.9,.3,1.25)' });
  }
  tickTimers();
  if (!timers.interval) timers.interval = setInterval(tickTimers, 250);
}

function tickTimers() {
  const now = Date.now();
  let changed = false;
  for (const t of timers.list) {
    const left = t.end - now;
    const item = timers.el?.querySelector(`[data-id="${t.id}"]`);
    if (left <= 0 && !t.done) {
      t.done = true;
      t.rings = 1;
      t.lastRing = now;
      changed = true;
      beep();
      toast(`¡Tiempo! ${t.label}`);
    }
    // Mientras no se quite, vuelve a sonar cada 6 segundos (durante un minuto).
    // Se cuenta desde que sonó (no desde la hora de fin): si la app estaba cerrada, no suena todo de golpe.
    if (t.done && t.rings < RING_TIMES && t.lastRing && now - t.lastRing >= 6000) {
      t.rings++;
      t.lastRing = now;
      beep();
    }
    if (!item) continue;
    item.classList.toggle('done', t.done);
    item.querySelector('.timer-left').textContent = t.done ? '¡Listo!' : fmtClock(left);
    const frac = t.done ? 1 : 1 - left / (t.total * 1000);
    item.querySelector('.ring-fg').setAttribute('stroke-dashoffset', String(RING * frac));
  }
  if (changed) saveTimers();
  if (!audioNeeded()) releaseAudio();
  syncCookTimers(now);
}

/* =========================================================
 * Modo cocina: un paso por pantalla, se pasa deslizando.
 * ========================================================= */

let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* no disponible */ }
}

function openCook(r, factor, servings) {
  const slides = [];
  if (r.ingredients.length) slides.push({ kind: 'ings' });
  r.steps.forEach((text, i) => slides.push({ kind: 'step', i, text }));
  const n = slides.length;

  const ov = document.createElement('div');
  ov.className = 'cook';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', `Modo cocina: ${r.title}`);
  ov.innerHTML = `
    <div class="cook-top">
      <button type="button" class="glass-btn" data-act="close" aria-label="Cerrar">${ICON.close}</button>
      <div class="cook-title">${esc(r.title)}</div>
      <div class="cook-count"></div>
    </div>
    <div class="cook-bars">${slides.map(() => '<i><b></b></i>').join('')}</div>
    <div class="cook-track">
      ${slides.map((s) => (s.kind === 'ings' ? `
        <section class="cook-slide">
          <div class="cook-kicker">Antes de empezar${r.servings ? ` · ${plural(servings, 'ración', 'raciones')}` : ''}</div>
          <div class="cook-big-e bob" aria-hidden="true">🧺</div>
          <h2 class="cook-h">Prepara los ingredientes</h2>
          <ul class="cook-ings">${r.ingredients.map((ing) => `<li>${ingredientIconHTML(ing)}<span>${ingredientHTML(scaleIngredient(ing, factor))}</span></li>`).join('')}</ul>
        </section>` : `
        <section class="cook-slide">
          <div class="cook-kicker">Paso ${s.i + 1} de ${r.steps.length}</div>
          <div class="cook-step-ico bob">${stepIconHTML(s.text)}</div>
          <p class="cook-text">${esc(s.text)}</p>
          <div class="cook-timers">${cookTimerHTML(s.text, `${r.title} · paso ${s.i + 1}`)}</div>
        </section>`)).join('')}
    </div>
    <div class="cook-nav">
      <button type="button" class="cook-prev" data-act="prev" aria-label="Anterior">${ICON.back}</button>
      <button type="button" class="cta cook-next" data-act="next"></button>
    </div>`;
  $app.append(ov);

  const track = ov.querySelector('.cook-track');
  const bars = [...ov.querySelectorAll('.cook-bars b')];
  const count = ov.querySelector('.cook-count');
  const next = ov.querySelector('.cook-next');
  const prev = ov.querySelector('.cook-prev');
  let idx = 0, raf = 0, closing = false;
  let target = -1; // paso al que se va con los botones (mientras se desplaza)

  function sync() {
    const w = track.clientWidth || 1;
    const pos = track.scrollLeft / w;
    if (target >= 0 && Math.abs(pos - target) > 0.02) idx = target;
    else { target = -1; idx = Math.min(n - 1, Math.max(0, Math.round(pos))); }
    bars.forEach((b, i) => { b.style.transform = `scaleX(${Math.min(1, Math.max(0, pos - i + 1))})`; });
    labels();
  }

  function labels() {
    count.textContent = `${idx + 1}/${n}`;
    next.textContent = idx === n - 1 ? '¡Terminado!' : 'Siguiente';
    next.classList.toggle('finish', idx === n - 1);
    prev.disabled = idx === 0;
  }

  // Al pulsar un botón, el contador y el botón cambian ya; el desplazamiento llega después.
  const goTo = (i) => {
    idx = target = i;
    labels();
    track.scrollTo({ left: i * track.clientWidth, behavior: motionOk() ? 'smooth' : 'auto' });
  };

  track.addEventListener('scroll', () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const before = idx;
      sync();
      if (idx !== before) haptic();
    });
  }, { passive: true });

  function close() {
    if (closing) return;
    closing = true;
    keepAwake(false);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('visibilitychange', onVis);
    animate(ov, [{ transform: 'none' }, { transform: 'translateY(100%)' }], { duration: 420, fill: 'forwards' }).then(() => ov.remove());
  }

  function finish() {
    haptic();
    const rec = getRecipe(r.id);
    if (rec) {
      rec.cooked += 1;
      rec.updated = Date.now();
      persist();
    }
    const done = document.createElement('div');
    done.className = 'cook-done';
    done.innerHTML = '<div class="cook-done-emoji">👨‍🍳</div><strong>¡Que aproveche!</strong><span>Receta terminada 🎉</span>';
    ov.append(done);
    animate(done, [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1.3)' });
    confetti(ov);
    setTimeout(() => { close(); nav.stack.forEach((p) => p.refresh?.()); }, motionOk() ? 1900 : 700);
  }

  const onKey = (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); if (idx < n - 1) goTo(idx + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); if (idx > 0) goTo(idx - 1); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  const onVis = () => { if (document.visibilityState === 'visible' && !closing) keepAwake(true); };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('visibilitychange', onVis);

  ov.addEventListener('click', (e) => {
    const big = e.target.closest('.cook-timer');
    if (big) {
      const t = timerFor(big);
      if (t) {
        timers.list = timers.list.filter((x) => x !== t);
        saveTimers();
        renderTimers();
        haptic();
      } else {
        startTimer(Number(big.dataset.timer), big.dataset.label);
        pop(big);
      }
      syncCookTimers();
      return;
    }
    const chip = e.target.closest('[data-timer]');
    if (chip) { startTimer(Number(chip.dataset.timer), chip.dataset.label); pop(chip); return; }
    const t = e.target.closest('[data-act]');
    if (!t) return;
    if (t.dataset.act === 'close') close();
    else if (t.dataset.act === 'prev') { if (idx > 0) goTo(idx - 1); }
    else if (t.dataset.act === 'next') { if (idx < n - 1) goTo(idx + 1); else finish(); }
  });

  keepAwake(true);
  sync();
  animate(ov, [{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 520 });
  stagger(ov.querySelectorAll('.cook-slide:first-child > *'), 60);
}

/* =========================================================
 * Arranque
 * ========================================================= */

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('.cook, .alert-wrap')) return;
  const top = nav.stack[nav.stack.length - 1];
  if (top?.kind === 'sheet') top.cancel?.();
  else if (top?.kind === 'push') back();
});

// Sin esto, Safari no muestra el efecto al pulsar (:active).
document.addEventListener('touchstart', () => {}, { passive: true });

async function start() {
  applyTheme();
  try {
    app.recipes = await loadRecipes();
  } catch (e) {
    console.error(e);
    app.recipes = [];
  }
  window.addEventListener('hashchange', onRoute);
  onRoute();
  loadTimers();
  Sync.start({
    getRecipes: () => app.recipes,
    setRecipes(list) {
      const same = JSON.stringify(list) === JSON.stringify(app.recipes);
      app.recipes = list;
      if (same) return;
      saveRecipes(list);
      refreshAll();
    },
    photosChanged: () => refreshAll(),
  });

  const splash = document.getElementById('splash');
  if (splash) {
    animate(splash, [{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: 'forwards', delay: 120 }).then(() => splash.remove());
  }

  if (!currentUser()) setTimeout(() => chooseUser().then(() => nav.stack.forEach((p) => p.refresh?.())), 500);

  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

start();
