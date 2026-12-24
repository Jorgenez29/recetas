'use strict';

/* =========================================================
 * Recetario compartido entre los iPhones (Firebase Firestore).
 *
 * - Sin configuración (firebase-config.js en null) no hace nada: todo queda en el dispositivo.
 * - Las recetas de la familia están en familias/{código}/recetas y las fotos (JPEG reducido)
 *   en familias/{código}/fotos. El código es la llave: lo crea la app, se guarda solo
 *   en los iPhones y NUNCA se escribe en estos archivos, que son públicos. Se pega una vez en Ajustes.
 * - Cada iPhone guarda además una copia local (localStorage + IndexedDB) para abrir al momento
 *   y funcionar sin conexión. Las favoritas son de cada persona y no se comparten.
 * - Al guardar, se comparan las recetas con lo que hay en la nube y se envía solo lo cambiado.
 * ========================================================= */

const FAMILY_KEY = 'recetas-familia';
const OLD_FAMILY_KEY = 'recetas-familia-antigua'; // { code, at }: el recetario anterior, hasta vaciarlo
const PENDING_KEY = 'recetas-familia-nueva'; // código nuevo a medio copiar (para seguir si se corta)
const PHOTO_VER_KEY = 'recetas-fotos-ver';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I, que se confunden

const Sync = (() => {
  let hooks = null; // { getRecipes, setRecipes, photosChanged }
  let backend = null;
  let key = localStorage.getItem(FAMILY_KEY) || '';
  let unsub = null;
  let status = 'local';
  let isOld = false; // este iPhone sigue con el código que estuvo publicado (hasta la versión 19)
  let working = false; // copiando o vaciando un recetario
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
    // Si se pega el mensaje entero, se busca el código dentro (el campo quita los saltos de línea).
    const inside = String(text || '').toUpperCase().match(/(?:^|[^A-Z0-9])((?:[A-HJ-NP-Z2-9]{5}-){3}[A-HJ-NP-Z2-9]{5})/);
    if (inside) return inside[1];
    const s = String(text || '').toUpperCase().replace(/.*#\/unir\//i, '').replace(/[^A-Z0-9]/g, '');
    if (s.length !== 20 || /[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/.test(s)) return '';
    return s.match(/.{5}/g).join('-');
  }

  /** Recetas de ejemplo que nadie ha tocado: no se suben si el recetario ya tiene recetas. */
  const isSample = (r) => r.id.startsWith('ejemplo-') || (SAMPLES.some((x) => x.title === r.title) && r.updated === r.created);

  /** ¿Es el código que estuvo publicado hasta la versión 19? (aquí solo está su huella) */
  async function isOldCode(code) {
    if (!code || !window.OLD_FAMILY_HASH || !crypto.subtle) return false;
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)));
    return [...h].map((b) => b.toString(16).padStart(2, '0')).join('') === window.OLD_FAMILY_HASH;
  }

  async function start(h) {
    hooks = h;
    if (!configured()) { setStatus('local'); return; }
    isOld = await isOldCode(key).catch(() => false);
    setStatus(key ? 'conectando' : 'sin-familia');
    whenBackend()
      .then((b) => {
        backend = b;
        if (key) connect();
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
    // El recetario antiguo ya se ha vaciado: aquí no se borra nada, falta pegar el código nuevo.
    if (isOld && !docs.length && (cloud.size || hooks.getRecipes().length)) {
      if (meta.fromCache) return;
      loaded = false;
      cloud.clear();
      setStatus('codigo-cambiado');
      return;
    }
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
      // Y las que se cambiaron aquí después (p. ej. mientras los demás ya usaban el código nuevo).
      const newer = list.map((r) => mine.get(r.id)).filter((m, i) => m && m.updated > list[i].updated && m.updated !== m.created);
      newer.forEach((m) => { list[list.findIndex((r) => r.id === m.id)] = m; });
      upload = [...upload, ...newer];
      upload.forEach((r) => { if (r.hasPhoto) { photoVer[r.id] = r.photoAt; } });
      savePhotoVer();
      list.push(...upload.filter((r) => !cloud.has(r.id)));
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

  /** Sin conexión, Firestore no contesta nunca: mejor avisar que quedarse esperando. */
  const inTime = (promise, ms = 30000) => {
    let t;
    return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('sin-respuesta')), ms); })])
      .finally(() => clearTimeout(t));
  };

  /** Copia una receta tal cual (la foto antes, para que quien la reciba ya pueda bajarla). */
  async function copyRecipe(from, to, { id, data }) {
    if (data.hasPhoto) {
      const photo = await inTime(backend.get(`familias/${from}/fotos/${id}`));
      if (photo) await inTime(backend.set(`familias/${to}/fotos/${id}`, photo));
    }
    await inTime(backend.set(`familias/${to}/recetas/${id}`, data));
  }

  /**
   * Pasa el recetario a un código nuevo: copia todas las recetas y fotos, comprueba que han llegado
   * y solo entonces cambia este iPhone. El antiguo no se toca. Si algo falla, todo sigue como estaba.
   */
  async function moveToNewCode(progress = () => {}) {
    if (!backend || !isOld || !loaded || working) throw new Error('sin-conexion');
    working = true;
    try {
      await backend.ready;
      const from = key;
      const at = Date.now();
      const code = normalizeCode(localStorage.getItem(PENDING_KEY)) || newCode();
      localStorage.setItem(PENDING_KEY, code);
      const docs = await inTime(backend.list(`familias/${from}/recetas`));
      if (!docs.length) throw new Error('vacio');
      if (!(await inTime(backend.get(`familias/${code}`)))) await inTime(backend.set(`familias/${code}`, { creado: at }));
      let n = 0;
      for (const d of docs) {
        await copyRecipe(from, code, d);
        progress(++n, docs.length);
      }
      const there = new Set((await inTime(backend.list(`familias/${code}/recetas`))).map((d) => d.id));
      if (docs.some((d) => !there.has(d.id))) throw new Error('incompleto');
      localStorage.setItem(OLD_FAMILY_KEY, JSON.stringify({ code: from, at }));
      await use(code);
      localStorage.removeItem(PENDING_KEY);
      return code;
    } finally { working = false; }
  }

  const oldFamily = () => { try { return JSON.parse(localStorage.getItem(OLD_FAMILY_KEY)); } catch { return null; } };

  /** Vacía el recetario antiguo (no se puede deshacer). Antes rescata lo que se haya añadido o cambiado allí. */
  async function emptyOld() {
    const old = oldFamily();
    if (!old || !backend || isOld || !loaded || working || old.code === key) throw new Error('sin-conexion');
    working = true;
    try {
      const docs = await inTime(backend.list(`familias/${old.code}/recetas`));
      const now = new Map((await inTime(backend.list(`${base()}/recetas`))).map((d) => [d.id, d.data]));
      for (const d of docs) {
        const t = Number(d.data.updated) || 0;
        if (t > old.at && t > (Number(now.get(d.id)?.updated) || 0)) await copyRecipe(old.code, key, d);
      }
      const photos = await inTime(backend.list(`familias/${old.code}/fotos`), 120000);
      for (const d of photos) await inTime(backend.del(`familias/${old.code}/fotos/${d.id}`));
      for (const d of docs) await inTime(backend.del(`familias/${old.code}/recetas/${d.id}`));
      localStorage.removeItem(OLD_FAMILY_KEY);
    } finally { working = false; }
  }

  /** Este iPhone pasa a usar ese código. */
  async function use(code) {
    key = code;
    isOld = await isOldCode(code).catch(() => false);
    localStorage.setItem(FAMILY_KEY, key);
    localStorage.removeItem(doneKey());
    await connect();
  }

  /** Devuelve true si el código existe y este iPhone se ha unido. */
  async function join(text) {
    const code = normalizeCode(text);
    if (!code) return false;
    if (!backend) throw new Error('sin-conexion');
    await backend.ready;
    const fam = await inTime(backend.get(`familias/${code}`));
    if (!fam) return false;
    if (code !== key) await use(code);
    return true;
  }

  return {
    start, push, join, moveToNewCode, emptyOld,
    get status() { return status; },
    get code() { return key; },
    get configured() { return configured(); },
    /** Falta el código nuevo: no hay ninguno o es el que estuvo publicado. */
    get needsCode() { return configured() && (!key || isOld); },
    get onOldCode() { return !!key && isOld; },
    get hasOld() { return !!oldFamily() && !isOld; },
    onStatus: (f) => { listeners.add(f); return () => listeners.delete(f); },
  };
})();
