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
 * el código del recetario (se crea en la app y no está en este archivo) y las reglas de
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
 * El recetario de la familia: todos los iPhones se conectan solos a este código al abrir la app
 * (el primero que se abre lo crea en Firebase). No lo cambies o cada iPhone verá un recetario distinto.
 */
window.FAMILY_CODE = '6UFNM-M7QP4-ZNYCY-UKUS9';
