// Firebase setup: anonymous sign-in, Realtime Database, server clock.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  initializeAuth, browserSessionPersistence, signInAnonymously, connectAuthEmulator,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  getDatabase, connectDatabaseEmulator, ref, onValue,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';
import { firebaseConfig } from './config.js';

export {
  ref, get, set, update, remove, onValue, onDisconnect, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';

// Add ?emulator to the URL to use the local Firebase emulators (see README).
export const EMULATOR = new URLSearchParams(location.search).has('emulator');

const EMULATOR_CONFIG = {
  apiKey: 'demo-key',
  projectId: 'demo-nchoot',
  databaseURL: 'https://demo-nchoot-default-rtdb.firebaseio.com',
};

export const isConfigured = () => EMULATOR || !/PASTE/.test(firebaseConfig.apiKey || '');

export let db;
export let uid;

let offset = 0;
/** Current time on Firebase's clock, so every device agrees on when a question ends. */
export const serverNow = () => Date.now() + offset;

export async function connect() {
  const config = EMULATOR ? EMULATOR_CONFIG : firebaseConfig;
  if (!config.databaseURL) throw new Error('databaseURL is missing');
  const app = initializeApp(config);
  // Session persistence: each browser tab is its own player and keeps its identity on reload.
  const auth = initializeAuth(app, { persistence: browserSessionPersistence });
  db = getDatabase(app);
  if (EMULATOR) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectDatabaseEmulator(db, '127.0.0.1', 9000);
  }
  await auth.authStateReady();
  uid = (auth.currentUser || (await signInAnonymously(auth)).user).uid;
  onValue(ref(db, '.info/serverTimeOffset'), (snap) => { offset = snap.val() || 0; });
}

/** Turns Firebase errors into something a person can act on. */
export function explain(err) {
  const code = err?.code || '';
  const msg = String(err?.message || err || 'Unknown error');
  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
    return 'Anonymous sign-in is turned off. In the Firebase console go to Authentication → Sign-in method and enable "Anonymous".';
  }
  if (code === 'auth/unauthorized-domain') {
    return `${location.hostname} is not an authorized domain. Add it in the Firebase console under Authentication → Settings → Authorized domains.`;
  }
  if (code === 'auth/invalid-api-key' || code.startsWith('auth/api-key')) {
    return 'The apiKey in js/config.js is not valid. Copy the config again from the Firebase console.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Could not reach Firebase. Check your connection, VPN or firewall.';
  }
  if (/PERMISSION_DENIED|permission.denied/i.test(msg)) {
    return 'The database refused the request. Check that the rules from database.rules.json are published (Realtime Database → Rules).';
  }
  if (/databaseURL|Database URL/i.test(msg)) {
    return 'databaseURL is missing in js/config.js. Copy it from the Firebase console: Realtime Database → Data, the URL above the data tree.';
  }
  return msg;
}
