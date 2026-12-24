'use strict';

/* =========================================================
 * Datos. Las recetas (texto) van en localStorage y las fotos en IndexedDB,
 * que admite mucho más espacio que localStorage (allí solo caben unos 5 MB).
 * ========================================================= */

const STORE_KEY = 'recetas-v2';
const OLD_KEY = 'recetas.v1'; // versión anterior, con las fotos dentro del texto

const CATEGORIES = ['Desayuno', 'Entrante', 'Principal', 'Postre', 'Merienda', 'Cena', 'Bebida', 'Otro'];

/** Emoji de cada categoría (en los filtros y en el formulario). */
const CAT_EMOJI = { Todas: '✨', Desayuno: '🥐', Entrante: '🥗', Principal: '🍲', Postre: '🍰', Merienda: '🥪', Cena: '🌙', Bebida: '🍹', Otro: '🍽️' };

/** Colores del degradado de las recetas sin foto, por categoría. */
const CAT_COLORS = {
  Desayuno: ['#f7d58b', '#eba45a'],
  Entrante: ['#c9dfa6', '#8fb56a'],
  Principal: ['#f2b48f', '#d9744a'],
  Postre: ['#f6c3cf', '#e08aa2'],
  Merienda: ['#f5d9b0', '#d9a06a'],
  Cena: ['#c4c0e8', '#7f79c2'],
  Bebida: ['#b9dcec', '#6eaed0'],
  Otro: ['#ddd5c8', '#ad9f8c'],
};

/** Los iconos más típicos, a mano en el formulario. */
const EMOJIS = ['🍝', '🥘', '🍲', '🥗', '🍳', '🐙', '🐟', '🦐', '🍗', '🥩', '🥔', '🥦', '🍕', '🥪', '🍞', '🥐', '🥞', '🍰', '🍮', '🍪', '🍹', '☕'];

/** Todos los iconos, por grupos («Ver todos»). */
const EMOJI_GROUPS = [
  ['Platos', ['🍝', '🥘', '🍲', '🥗', '🍳', '🍛', '🍜', '🍚', '🍙', '🍣', '🍱', '🥟', '🍤', '🥠', '🍢', '🍥', '🫕', '🥣', '🍕', '🌮', '🌯', '🫔', '🥙', '🧆', '🥪', '🍔', '🌭', '🍟', '🥓', '🫓', '🥫', '🧇']],
  ['Carnes y huevos', ['🍗', '🍖', '🥩', '🥓', '🌭', '🥚', '🍳', '🐔', '🐖', '🐄', '🐑', '🦃', '🐇']],
  ['Del mar', ['🐙', '🐟', '🐠', '🦐', '🦞', '🦀', '🦑', '🦪', '🐡', '🍤', '🐚', '🍣']],
  ['De la huerta', ['🥔', '🥦', '🥬', '🥒', '🌽', '🥕', '🫑', '🌶️', '🍅', '🍆', '🧅', '🧄', '🍄', '🥑', '🫛', '🫘', '🥜', '🌰', '🫒', '🌿', '🌱', '🎃']],
  ['Frutas', ['🍎', '🍏', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🫐', '🍈', '🍒', '🍑', '🥭', '🍍', '🥥', '🥝']],
  ['Pan y quesos', ['🍞', '🥖', '🥐', '🥯', '🥨', '🫓', '🧀', '🧈', '🥛']],
  ['Dulces', ['🍰', '🎂', '🧁', '🥧', '🍮', '🍪', '🍩', '🥞', '🧇', '🍫', '🍬', '🍭', '🍯', '🍦', '🍨', '🍧', '🥮', '🍡']],
  ['Bebidas', ['☕', '🍵', '🫖', '🧉', '🥤', '🧋', '🧃', '🍹', '🍸', '🍷', '🍺', '🍻', '🥂', '🍾', '🥃', '🍶', '🥛', '🧊']],
  ['Fiestas', ['🎄', '🎅', '🎃', '🎉', '🥳', '🎂', '💝', '🐣', '🔥', '⭐', '❤️', '🌙', '☀️', '🍽️', '🥄', '🔪']],
];

/** Quién usa la app en este iPhone (se elige en Ajustes, sin contraseña). */
const USERS = [
  // El id se queda en «mari-carmen» para que sus recetas ya guardadas sigan siendo suyas.
  { id: 'mari-carmen', name: 'Mamá', initials: 'M', color: '#c4507a', color2: '#f08fa8', emoji: '🥘', portrait: 'madre' },
  { id: 'jorge', name: 'Jorge', initials: 'J', color: '#2f74b5', color2: '#6cb6e8', emoji: '🍳', portrait: 'hijo' },
  { id: 'lorena', name: 'Lorena', initials: 'L', color: '#d9772a', color2: '#f6c35a', emoji: '🧁', portrait: 'hija' },
];
const USER_KEY = 'recetas-usuario';
const userById = (id) => USERS.find((u) => u.id === id) || null;
const currentUser = () => userById(localStorage.getItem(USER_KEY));

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/**
 * Las categorías de una receta (puede tener varias: «Cena» y «Principal»).
 * Admite también el formato antiguo, con una sola en `category`. «Otro» solo si no hay ninguna más.
 */
function recipeCategories(r) {
  const raw = Array.isArray(r.categories) ? r.categories : [r.category];
  const cats = CATEGORIES.filter((c) => raw.includes(c)); // sin repetir y siempre en el mismo orden
  const real = cats.filter((c) => c !== 'Otro');
  return real.length ? real : ['Otro'];
}

/** Deja una receta con todos sus campos y del tipo correcto (sirve también para importar). */
function cleanRecipe(r) {
  const list = (v) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []);
  return {
    id: typeof r.id === 'string' && r.id ? r.id : uid(),
    title: String(r.title || '').trim(),
    categories: recipeCategories(r),
    category: recipeCategories(r)[0], // la principal (da el color); se guarda también para copias antiguas
    emoji: typeof r.emoji === 'string' && r.emoji ? r.emoji : '🍽️',
    hasPhoto: !!r.hasPhoto,
    photoAt: Number(r.photoAt) || 0, // cuándo cambió la foto (para saber si hay que bajarla de la nube)
    time: Math.max(0, parseInt(r.time, 10) || 0),
    servings: Math.max(0, parseInt(r.servings, 10) || 0),
    ingredients: list(r.ingredients),
    steps: list(r.steps),
    notes: String(r.notes || '').trim(),
    favorite: !!r.favorite,
    owner: userById(r.owner) ? r.owner : '',
    cooked: Math.max(0, parseInt(r.cooked, 10) || 0),
    created: Number(r.created) || Date.now(),
    updated: Number(r.updated) || Number(r.created) || Date.now(),
  };
}

const SAMPLES = [
  {
    title: 'Tortilla de patatas', owner: 'mari-carmen', categories: ['Principal', 'Cena'], emoji: '🍳', time: 40, servings: 4, favorite: true,
    ingredients: ['5 huevos', '600 g patatas', '1 cebolla', '200 ml aceite de oliva', 'Sal al gusto'],
    steps: [
      'Pela y corta las patatas en láminas finas. Pica la cebolla.',
      'Fríe las patatas y la cebolla a fuego medio en abundante aceite durante 20 minutos, hasta que estén tiernas.',
      'Escúrrelas y mézclalas con los huevos batidos y sal. Deja reposar 5 minutos.',
      'Cuaja en una sartén con un poco de aceite 2 minutos, dale la vuelta con un plato y termina de cuajar.',
    ],
    notes: 'Si te gusta jugosa, cuájala solo 2 minutos por cada lado.',
  },
  {
    title: 'Gazpacho andaluz', owner: 'lorena', categories: ['Entrante', 'Cena'], emoji: '🥗', time: 15, servings: 4,
    ingredients: ['1 kg tomates maduros', '1 pimiento verde', '1/2 pepino', '1 diente de ajo', '50 ml aceite de oliva', '2 cucharadas vinagre de Jerez', 'Sal'],
    steps: [
      'Lava y trocea todas las verduras.',
      'Tritura todo junto con el aceite, el vinagre y la sal.',
      'Cuela si lo quieres más fino y enfría en la nevera al menos 1 hora.',
    ],
  },
  {
    title: 'Lentejas estofadas', owner: 'jorge', category: 'Principal', emoji: '🍲', time: 60, servings: 4,
    ingredients: ['400 g lentejas pardinas', '1 chorizo', '2 zanahorias', '1 cebolla', '1 pimiento rojo', '2 dientes de ajo', '1 cucharadita pimentón', '1 hoja de laurel', 'Aceite y sal'],
    steps: [
      'Pica la cebolla, el pimiento, el ajo y la zanahoria.',
      'Sofríe las verduras en una olla con aceite durante 10 minutos.',
      'Añade el pimentón, el chorizo en rodajas, las lentejas y el laurel. Cubre con agua.',
      'Cuece a fuego suave 40 minutos, hasta que las lentejas estén tiernas. Ajusta de sal.',
    ],
    notes: 'Están aún mejor al día siguiente.',
  },
  {
    title: 'Bizcocho de yogur', owner: 'mari-carmen', categories: ['Desayuno', 'Postre', 'Merienda'], emoji: '🍰', time: 50, servings: 8,
    ingredients: ['1 yogur natural', '3 huevos', '2 medidas de yogur de azúcar', '3 medidas de yogur de harina', '1 medida de yogur de aceite', '1 sobre de levadura'],
    steps: [
      'Precalienta el horno a 180 °C.',
      'Bate los huevos con el azúcar hasta que blanqueen.',
      'Añade el yogur y el aceite, y después la harina tamizada con la levadura.',
      'Vierte en un molde engrasado y hornea 35–40 minutos.',
    ],
    notes: 'Usa el vaso del yogur como medida.',
  },
];

/* ---------- Fotos en IndexedDB ---------- */

const PhotoDB = (() => {
  let opening = null;
  function open() {
    if (!opening) {
      opening = new Promise((resolve, reject) => {
        const req = indexedDB.open('recetas', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('photos');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return opening;
  }
  async function run(mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('photos', mode);
      const req = action(tx.objectStore('photos'));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }
  // Se guardan los bytes y el tipo (no el Blob): es lo más fiable en Safari.
  return {
    async get(id) {
      const v = await run('readonly', (s) => s.get(id));
      return v ? new Blob([v.data], { type: v.type }) : null;
    },
    async put(id, blob) {
      const data = await blob.arrayBuffer();
      return run('readwrite', (s) => s.put({ type: blob.type || 'image/jpeg', data }, id));
    },
    del: (id) => run('readwrite', (s) => s.delete(id)),
    clear: () => run('readwrite', (s) => s.clear()),
  };
})();

/** Direcciones (object URL) de las fotos ya cargadas, por id de receta. */
const photoURLs = new Map();

async function loadPhoto(id) {
  try {
    const blob = await PhotoDB.get(id);
    if (blob) setPhotoURL(id, blob);
  } catch (e) { console.warn('Foto no disponible', id, e); }
}

function setPhotoURL(id, blob) {
  const old = photoURLs.get(id);
  if (old) URL.revokeObjectURL(old);
  if (blob) photoURLs.set(id, URL.createObjectURL(blob));
  else photoURLs.delete(id);
}

async function savePhoto(id, blob) {
  await PhotoDB.put(id, blob);
  setPhotoURL(id, blob);
}

async function deletePhoto(id) {
  setPhotoURL(id, null);
  try { await PhotoDB.del(id); } catch (e) { console.warn(e); }
}

function dataURLToBlob(url) {
  const [head, body] = url.split(',');
  const type = (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

/* ---------- Recetas ---------- */

function saveRecipes(list) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
    return true;
  } catch (e) {
    console.error(e);
    return false;
  }
}

/** Carga las recetas: las guardadas, las de la versión anterior o, la primera vez, las de ejemplo. */
async function loadRecipes() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const list = JSON.parse(raw).map(cleanRecipe);
      await Promise.all(list.filter((r) => r.hasPhoto).map((r) => loadPhoto(r.id)));
      return list;
    }
  } catch (e) { console.error(e); }

  // Versión anterior: las fotos iban dentro del texto. Se pasan a IndexedDB.
  try {
    const old = localStorage.getItem(OLD_KEY);
    if (old) {
      const list = [];
      for (const o of JSON.parse(old)) {
        const r = cleanRecipe(o);
        if (typeof o.photo === 'string' && o.photo.startsWith('data:image/')) {
          try { await savePhoto(r.id, dataURLToBlob(o.photo)); r.hasPhoto = true; } catch (e) { console.warn(e); }
        }
        if (r.title) list.push(r);
      }
      if (saveRecipes(list)) localStorage.removeItem(OLD_KEY);
      return list;
    }
  } catch (e) { console.error(e); }

  const now = Date.now();
  const list = SAMPLES.map((s, i) => cleanRecipe({ ...s, id: `ejemplo-${i + 1}`, created: now - i * 1000 }));
  saveRecipes(list);
  return list;
}
