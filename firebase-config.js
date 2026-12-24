/*
 * Configuración de Firebase (recetario compartido entre los iPhones).
 * Si se quita, la app funciona solo en cada dispositivo.
 *
 * Para activarla, pega aquí el objeto firebaseConfig del proyecto
 * (Consola de Firebase › ⚙️ Configuración del proyecto › Tus apps › App web). Ejemplo:
 *
 * window.FIREBASE_CONFIG = {
 *   apiKey: '…',
 *   authDomain: '…',
 *   projectId: '…',
 *   storageBucket: '…',
 *   messagingSenderId: '…',
 *   appId: '…',
 * };
 *
 * Estos datos no son secretos (solo identifican el proyecto). Lo que protege las recetas es
 * el código del recetario (se crea en la app y nunca se escribe aquí) y las reglas de
 * firestore.rules.
 */
window.FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAEhghNRSuZoVKFbNgjY8rJfnrdRLADlMk',
  authDomain: 'recetas-f1009.firebaseapp.com',
  projectId: 'recetas-f1009',
  storageBucket: 'recetas-f1009.firebasestorage.app',
  messagingSenderId: '241768101383',
  appId: '1:241768101383:web:945b4423389c21c3325ca2',
};

/*
 * El código del recetario NO va aquí: este archivo es público y ese código es la llave de las recetas.
 * Cada iPhone guarda el suyo (se pega una vez en Ajustes).
 *
 * Hasta la versión 19 el código iba escrito en este archivo. Esto es solo su huella (SHA-256), para que
 * la app reconozca los iPhones que aún lo usan y les pida el nuevo. Con la huella no se puede entrar.
 */
window.OLD_FAMILY_HASH = '0e35b423c5e2bcb94a8be0b2917ac1794c38f0aa5840609c8232ad507de19817';
