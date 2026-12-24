/*
 * Conexión con Firebase (Auth anónima + Firestore). Solo se carga si firebase-config.js tiene datos.
 * Expone window.CloudBackend, una interfaz mínima que usa sync.js; así la app no depende
 * directamente de Firebase y sigue funcionando si no se puede cargar (p. ej. sin conexión).
 */
const FIREBASE_VERSION = '10.12.2';
const FIREBASE_BASE = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;

(async () => {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.apiKey) return;
  try {
    const [appMod, authMod, fs] = await Promise.all([
      import(`${FIREBASE_BASE}/firebase-app.js`),
      import(`${FIREBASE_BASE}/firebase-auth.js`),
      import(`${FIREBASE_BASE}/firebase-firestore.js`),
    ]);
    const app = appMod.initializeApp(cfg);
    const auth = authMod.getAuth(app); // la sesión (anónima) se guarda en el iPhone
    // Caché persistente: funciona sin conexión y los cambios pendientes no se pierden si iOS cierra la app.
    const db = fs.initializeFirestore(app, {
      ignoreUndefinedProperties: true,
      localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
    });

    // Sin contraseña: cada iPhone entra como usuario anónimo. Lo que da acceso es el código del recetario.
    const ready = new Promise((resolve) => {
      const tryIn = () => authMod.signInAnonymously(auth).catch((e) => console.warn('Firebase: sin sesión todavía', e.code || e));
      authMod.onAuthStateChanged(auth, (u) => { if (u) resolve(u); else tryIn(); });
      addEventListener('online', () => { if (!auth.currentUser) tryIn(); });
    });

    const ref = (path) => fs.doc(db, path);

    window.CloudBackend = {
      ready,
      /** Escucha una colección: cb(documentos [{ id, data }], { fromCache }). Devuelve la función para dejar de escuchar. */
      listen(path, cb, onError) {
        return fs.onSnapshot(fs.collection(db, path), { includeMetadataChanges: true },
          (snap) => cb(snap.docs.map((d) => ({ id: d.id, data: d.data() })), { fromCache: snap.metadata.fromCache }),
          onError);
      },
      async get(path) {
        const snap = await fs.getDoc(ref(path));
        return snap.exists() ? snap.data() : null;
      },
      /** Lee una colección entera del servidor (nunca de la copia local): [{ id, data }]. */
      async list(path) {
        const snap = await fs.getDocsFromServer(fs.collection(db, path));
        return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
      },
      set: (path, data) => fs.setDoc(ref(path), data),
      del: (path) => fs.deleteDoc(ref(path)),
      /** Corta y vuelve a abrir la conexión: iOS la deja colgada tras estar en segundo plano. */
      async reconnect() { await fs.disableNetwork(db); await fs.enableNetwork(db); },
    };
    dispatchEvent(new Event('cloud-ready'));
  } catch (e) {
    console.error('No se ha podido cargar Firebase', e);
    dispatchEvent(new CustomEvent('cloud-error', { detail: e }));
  }
})();
