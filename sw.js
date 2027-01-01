// Guarda la app para que funcione sin conexión.
// Al cambiar cualquier archivo, sube el número de CACHE (y el mismo en APP_VERSION, en app.js)
// para que el iPhone descargue la nueva versión.
const CACHE = 'recetas-v23';
// El lector de fotos (ocr/, ~27 MB, unos 15 de descarga) va en su propia caché, que no se borra al actualizar la app:
// se descarga una sola vez, la primera vez que se usa «Hacer foto».
const OCR_CACHE = 'recetas-ocr-2';
const FILES = [
  './', 'index.html', 'styles.css', 'fuentes/caveat-latin.woff2', 'fuentes/caveat-latin-ext.woff2', 'fuentes/nunito-latin.woff2', 'fuentes/nunito-latin-ext.woff2', 'motion.js', 'db.js', 'scale.js', 'ingredientes.js', 'pasos.js', 'retratos.js', 'cantidades.js', 'leer-receta.js', 'foto-receta.js', 'sugerencias.js',
  'firebase-config.js', 'sync.js', 'app.js', 'cloud.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== OCR_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Primero la red (para ver siempre lo último) y, si no hay conexión o tarda, lo guardado.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  // La librería de Firebase (cada versión tiene su propia dirección): se guarda la primera vez
  // para que la app arranque también sin conexión.
  if (req.method === 'GET' && req.url.startsWith('https://www.gstatic.com/firebasejs/')) {
    event.respondWith(caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    }));
    return;
  }
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (new URL(req.url).pathname.includes('/ocr/')) {
    event.respondWith(caches.open(OCR_CACHE).then(async (cache) => {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    }));
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await Promise.race([
        fetch(req),
        new Promise((_, reject) => setTimeout(() => reject(new Error('lento')), 3500)),
      ]);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      return (await cache.match(req, { ignoreSearch: true })) || (await cache.match('index.html')) || Response.error();
    }
  })());
});
