// Firebase setup: anonymous sign-in, Realtime Database, server clock.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  initializeAuth, browserSessionPersistence, signInAnonymously, connectAuthEmulator,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  getDatabase, connectDatabaseEmulator, ref, onValue,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';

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

// The Firebase web config is not in the code: it is read from firebase.config.json next to
// index.html. Locally you create that file from firebase.config.example.json (it's gitignored);
// on GitHub Pages the deploy workflow writes it from the FIREBASE_CONFIG repository secret.
const CONFIG_URL = './firebase.config.json';

function configError(code, message) {
  return Object.assign(new Error(message), { code });
}

async function loadConfig() {
  if (EMULATOR) return EMULATOR_CONFIG;
  const res = await fetch(CONFIG_URL, { cache: 'no-store' })
    .catch(() => { throw configError('config/missing', 'firebase.config.json could not be downloaded.'); });
  if (!res.ok) throw configError('config/missing', 'firebase.config.json was not found.');
  const config = await res.json()
    .catch(() => { throw configError('config/invalid', 'firebase.config.json is not valid JSON.'); });
  if (/YOUR_/.test(JSON.stringify(config))) {
    throw configError('config/placeholder', 'firebase.config.json still has the example values.');
  }
  const missing = ['apiKey', 'projectId', 'databaseURL'].filter((k) => !config?.[k]);
  if (missing.length) throw configError('config/incomplete', `firebase.config.json is missing: ${missing.join(', ')}.`);
  return config;
}

export let db;
export let uid;

let offset = 0;
/** Current time on Firebase's clock, so every device agrees on when a question ends. */
export const serverNow = () => Date.now() + offset;

export async function connect() {
  const app = initializeApp(await loadConfig());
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
  if (code.startsWith('config/')) {
    const fix = code === 'config/invalid'
      ? ' Keys and text values need double quotes, like "apiKey": "AIza…".'
      : '';
    return `${msg}${fix} Running locally: copy firebase.config.example.json to firebase.config.json and fill in your values. On GitHub Pages: set the FIREBASE_CONFIG repository secret and run the deploy workflow again. See the README.`;
  }
  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
    return 'Anonymous sign-in is turned off. In the Firebase console go to Authentication → Sign-in method and enable "Anonymous".';
  }
  if (code === 'auth/unauthorized-domain') {
    return `${location.hostname} is not an authorized domain. Add it in the Firebase console under Authentication → Settings → Authorized domains.`;
  }
  // A website-restricted API key refuses other addresses with "Permission denied on the service".
  if (code.startsWith('auth/permission-denied') || /referr?er/i.test(code) || /referr?er/i.test(msg)) {
    return `This address (${location.origin}) is not allowed to use the Firebase API key. Add it in Google Cloud console → APIs & Services → Credentials → Browser key → Application restrictions → Websites.`;
  }
  if (code === 'auth/invalid-api-key' || code.startsWith('auth/api-key')) {
    return 'The apiKey in firebase.config.json is not valid. Copy the config again from the Firebase console.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Could not reach Firebase. Check your connection, VPN or firewall.';
  }
  if (/PERMISSION_DENIED|permission.denied/i.test(msg)) {
    return 'The database refused the request. Check that the rules from database.rules.json are published (Realtime Database → Rules).';
  }
  if (/databaseURL|Database URL/i.test(msg)) {
    return 'databaseURL is missing in firebase.config.json. Copy it from the Firebase console: Realtime Database → Data, the URL above the data tree.';
  }
  return msg;
}
