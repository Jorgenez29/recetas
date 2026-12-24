'use strict';

/* =========================================================
 * Recetario compartido entre los iPhones (Firebase Firestore).
 *
 * - Sin configuración (firebase-config.js en null) no hace nada: todo queda en el dispositivo.
 * - Las recetas de la familia están en familias/{código}/recetas y las fotos (JPEG reducido)
 *   en familias/{código}/fotos. El código es fijo (window.FAMILY_CODE, en firebase-config.js):
 *   todos los iPhones se conectan solos al abrir la app.
 * - Cada iPhone guarda además una copia local (localStorage + IndexedDB) para abrir al momento
 *   y funcionar sin conexión. Las favoritas son de cada persona y no se comparten.
 * - Al guardar, se comparan las recetas con lo que hay en la nube y se envía solo lo cambiado.
 * ========================================================= */

const FAMILY_KEY = 'recetas-familia';
const PHOTO_VER_KEY = 'recetas-fotos-ver';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I, que se confunden

const Sync = (() => {
  let hooks = null; // { getRecipes, setRecipes, photosChanged }
  let backend = null;
  let key = localStorage.getItem(FAMILY_KEY) || '';
  let unsub = null;
  let status = 'local';
  let loaded = false; // ya se ha recibido la lista de la nube
  const cloud = new Map(); // id → JSON de la receta tal como está en la nube
  const fetching = new Set();
  const listeners = new Set();
  const photoVer = (() => { try { return JSON.parse(localStorage.getItem(PHOTO_VER_KEY)) || {}; } catch { return {}; } })();

  const configured = () => !!(window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.apiKey) || !!window.CloudBackend;
  const base = () => `familias/${key}`;
  const shared = (r) => { const { favorite, ...rest } = cleanRecipe(r); return rest; };
  const savePhotoVer = () => localStorage.setItem(PHOTO_VER_KEY, JSON.stringify(photoVer));
  const doneKey = () => `recetas-subidas-${key}`;

  function setStatus(s) {
    if (s === status) return;
    status = s;
    listeners.forEach((f) => f(s));
  }

  function whenBackend() {
    if (window.CloudBackend) return Promise.resolve(window.CloudBackend);
    return new Promise((resolve, reject) => {
      addEventListener('cloud-ready', () => resolve(window.CloudBackend), { once: true });
      addEventListener('cloud-error', (e) => reject(e.detail), { once: true });
    });
  }

  /** Formato del código: ABCDE-FGHJK-LMNPQ-RSTUV (100 bits al azar). */
  function newCode() {
    const bytes = crypto.getRandomValues(new Uint8Array(20));
    const s = [...bytes].map((b) => CODE_ALPHABET[b % 32]).join('');
    return s.match(/.{5}/g).join('-');
  }
  function normalizeCode(text) {
    const s = String(text || '').toUpperCase().replace(/.*#\/unir\//i, '').replace(/[^A-Z0-9]/g, '');
    if (s.length !== 20 || /[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/.test(s)) return '';
    return s.match(/.{5}/g).join('-');
  }

  /** Recetas de ejemplo que nadie ha tocado: no se suben si el recetario ya tiene recetas. */
  const isSample = (r) => r.id.startsWith('ejemplo-') || (SAMPLES.some((x) => x.title === r.title) && r.updated === r.created);

  /** El recetario de la familia, fijo en firebase-config.js: siempre compartido, sin códigos que pegar. */
  const FIXED = normalizeCode(window.FAMILY_CODE || '');
  if (FIXED && key !== FIXED) {
    key = FIXED;
    localStorage.setItem(FAMILY_KEY, key);
  }

  /** Si el recetario aún no existe en Firebase, lo crea el primer iPhone que se abre. */
  async function ensureFamily() {
    await backend.ready;
    if (await backend.get(base())) return;
    try {
      await backend.set(base(), { creado: Date.now() });
    } catch (e) {
      if (!(await backend.get(base()))) throw e; // otro iPhone lo ha creado a la vez: no pasa nada
    }
  }

  async function connectFixed() {
    setStatus('conectando');
    try {
      await ensureFamily();
    } catch (e) {
      console.error(e);
      setStatus(navigator.onLine === false ? 'sin-conexion' : e && e.code === 'permission-denied' ? 'sin-permiso' : 'error');
      addEventListener('online', () => connectFixed(), { once: true });
      return;
    }
    connect();
  }

  function start(h) {
    hooks = h;
    if (!configured()) { setStatus('local'); return; }
    setStatus(key ? 'conectando' : 'sin-familia');
    whenBackend()
      .then((b) => {
        backend = b;
        if (FIXED) connectFixed();
        else if (key) connect();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && key) backend.reconnect?.().catch(() => {});
        });
      })
      .catch(() => setStatus(key ? 'sin-conexion' : 'local'));
  }

  async function connect() {
    unsub?.();
    unsub = null;
    cloud.clear();
    loaded = false;
    setStatus('conectando');
    try { await backend.ready; } catch (e) { console.error(e); setStatus('error'); return; }
    unsub = backend.listen(`${base()}/recetas`, onSnapshot, (e) => {
      console.error('Firebase', e);
      setStatus(e && e.code === 'permission-denied' ? 'sin-permiso' : 'error');
    });
  }

  function onSnapshot(docs, meta) {
    const firstTime = !localStorage.getItem(doneKey());
    // La primera vez hay que esperar a la nube de verdad (no a la copia local, que está vacía).
    if (firstTime && meta.fromCache) return;
    setStatus(meta.fromCache ? (navigator.onLine === false ? 'sin-conexion' : 'conectando') : 'conectado');

    const mine = new Map(hooks.getRecipes().map((r) => [r.id, r]));
    cloud.clear();
    const list = docs.map((d) => {
      const r = cleanRecipe({ ...d.data, id: d.id, favorite: !!mine.get(d.id)?.favorite });
      cloud.set(r.id, JSON.stringify(shared(r)));
      return r;
    });

    let upload = [];
    if (firstTime) {
      // Al crear o unirse: se suben las recetas de este iPhone que no estén ya (las de ejemplo, solo si está vacío).
      localStorage.setItem(doneKey(), '1');
      upload = hooks.getRecipes().filter((r) => !cloud.has(r.id) && (!docs.length || !isSample(r)));
      upload.forEach((r) => { if (r.hasPhoto) { photoVer[r.id] = r.photoAt; } });
      savePhotoVer();
      list.push(...upload);
    }
    loaded = true;
    hooks.setRecipes(list);
    upload.forEach((r) => write(r));
    syncPhotos(list);
  }

  /** Envía una receta si ha cambiado respecto a la nube (y su foto, si es nueva). */
  function write(r) {
    const data = shared(r);
    const json = JSON.stringify(data);
    const before = cloud.get(r.id);
    if (before === json) return;
    const prev = before ? JSON.parse(before) : null;
    cloud.set(r.id, json);
    const photoChanged = r.hasPhoto && (!prev || !prev.hasPhoto || prev.photoAt !== r.photoAt);
    const photoGone = !r.hasPhoto && prev && prev.hasPhoto;
    const send = () => backend.set(`${base()}/recetas/${r.id}`, data).catch((e) => warn('guardar receta', e));
    if (photoChanged) {
      photoVer[r.id] = r.photoAt;
      savePhotoVer();
      // La foto antes que la receta: así quien la reciba ya puede descargarla.
      uploadPhoto(r).finally(send);
    } else {
      if (photoGone) backend.del(`${base()}/fotos/${r.id}`).catch((e) => warn('borrar foto', e));
      send();
    }
  }

  /** Lo que haya cambiado en este iPhone, a la nube. Se llama después de cada guardado. */
  function push(recipes) {
    if (!backend || !key || !loaded) return;
    const ids = new Set(recipes.map((r) => r.id));
    recipes.forEach(write);
    for (const id of [...cloud.keys()]) {
      if (ids.has(id)) continue;
      const prev = JSON.parse(cloud.get(id));
      cloud.delete(id);
      backend.del(`${base()}/recetas/${id}`).catch((e) => warn('borrar receta', e));
      if (prev.hasPhoto) backend.del(`${base()}/fotos/${id}`).catch((e) => warn('borrar foto', e));
    }
  }

  /* ---------- Fotos ---------- */

  async function uploadPhoto(r) {
    try {
      const blob = await PhotoDB.get(r.id);
      if (!blob) return;
      const data = await blobToDataURL(await shrinkForCloud(blob));
      await Promise.race([
        backend.set(`${base()}/fotos/${r.id}`, { data, photoAt: r.photoAt }),
        new Promise((res) => setTimeout(res, 4000)), // sin conexión, Firestore la guarda y la envía después
      ]);
    } catch (e) { warn('subir foto', e); }
  }

  /** Una copia más pequeña para la nube (un documento de Firestore admite como mucho 1 MB). */
  async function shrinkForCloud(blob) {
    if (blob.size < 350 * 1024) return blob;
    const img = await createImageBitmap(blob);
    let side = 1100, quality = 0.78, out = blob;
    for (let i = 0; i < 4; i++) {
      const k = Math.min(1, side / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      out = await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
      if (out && out.size < 600 * 1024) break;
      side *= 0.8; quality -= 0.08;
    }
    return out || blob;
  }

  function syncPhotos(list) {
    let changed = false;
    for (const r of list) {
      if (r.hasPhoto) {
        if (photoVer[r.id] !== r.photoAt || !photoURLs.has(r.id)) fetchPhoto(r, 0);
      } else if (photoURLs.has(r.id) || r.id in photoVer) {
        deletePhoto(r.id);
        delete photoVer[r.id];
        changed = true;
      }
    }
    if (changed) { savePhotoVer(); hooks.photosChanged(); }
  }

  async function fetchPhoto(r, tries) {
    if (fetching.has(r.id) && !tries) return;
    fetching.add(r.id);
    try {
      // Puede que ya esté guardada en este iPhone (p. ej. la subió él mismo).
      if (photoVer[r.id] === r.photoAt && !photoURLs.has(r.id)) {
        await loadPhoto(r.id);
        if (photoURLs.has(r.id)) { fetching.delete(r.id); hooks.photosChanged(); return; }
      }
      const doc = await backend.get(`${base()}/fotos/${r.id}`);
      if (doc && typeof doc.data === 'string' && (doc.photoAt || 0) >= (r.photoAt || 0)) {
        await savePhoto(r.id, dataURLToBlob(doc.data));
        photoVer[r.id] = doc.photoAt || 0;
        savePhotoVer();
        fetching.delete(r.id);
        hooks.photosChanged();
        return;
      }
    } catch (e) { warn('bajar foto', e); }
    if (tries < 6) setTimeout(() => fetchPhoto(r, tries + 1), 3000 * (tries + 1));
    else fetching.delete(r.id);
  }

  function warn(what, e) { console.warn(`Recetario compartido: no se ha podido ${what}`, e); }

  /* ---------- Crear, unirse, salir ---------- */

  async function create() {
    if (!backend) throw new Error('sin-conexion');
    await backend.ready;
    const code = newCode();
    await backend.set(`familias/${code}`, { creado: Date.now() });
    key = code;
    localStorage.setItem(FAMILY_KEY, key);
    localStorage.removeItem(doneKey());
    await connect();
    return code;
  }

  /** Devuelve true si el código existe y este iPhone se ha unido. */
  async function join(text) {
    const code = normalizeCode(text);
    if (!code) return false;
    if (!backend) throw new Error('sin-conexion');
    await backend.ready;
    const fam = await backend.get(`familias/${code}`);
    if (!fam) return false;
    key = code;
    localStorage.setItem(FAMILY_KEY, key);
    localStorage.removeItem(doneKey());
    await connect();
    return true;
  }

  /** Deja de compartir en este iPhone; las recetas se quedan aquí como copia. */
  function leave() {
    unsub?.();
    unsub = null;
    localStorage.removeItem(doneKey());
    key = '';
    localStorage.removeItem(FAMILY_KEY);
    cloud.clear();
    loaded = false;
    setStatus('sin-familia');
  }

  return {
    start, push, create, join, leave, normalizeCode,
    get status() { return status; },
    get code() { return key; },
    get configured() { return configured(); },
    link: () => `${location.origin}${location.pathname}#/unir/${key}`,
    onStatus: (f) => { listeners.add(f); return () => listeners.delete(f); },
  };
})();
