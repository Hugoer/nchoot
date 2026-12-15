// Entry point: connect to Firebase, then show the home screen or resume a game in progress.
import { connect, isConfigured, explain, db, ref, onValue } from './fb.js';
import { h, screen, fatal, topbar } from './ui.js';
import * as host from './host.js';
import * as player from './player.js';

async function main() {
  if (!isConfigured()) {
    fatal('Firebase is not configured yet',
      'Open js/config.js and paste your Firebase web app config. The README explains where to find it.');
    return;
  }
  screen('loading', () => ({ el: h('div.center', {}, h('div.spinner', { 'aria-label': 'Loading' })) }));
  try {
    await connect();
  } catch (e) {
    console.error(e);
    fatal('Could not connect to Firebase', explain(e));
    return;
  }
  watchConnection();

  if (host.hasSession()) return host.resume();
  if (player.hasSession()) return player.resume();
  const pin = new URLSearchParams(location.search).get('pin');
  if (pin) return player.join(pin);
  home();
}

function home() {
  screen('home', () => ({
    el: h('main.wrap.narrow.home.enter', {},
      topbar(),
      h('section.hero', {},
        h('h1', {}, 'Live quiz for the team'),
        h('p', {}, 'One person hosts on a shared screen; everyone else plays from their phone or laptop.')),
      h('div.stack', {},
        h('button.btn.primary.big', { onclick: () => player.join('') }, 'Join a game'),
        h('button.btn.ghost.big', { onclick: () => host.setup() }, 'Host a game'))),
  }));
}

// Shows a banner when the realtime connection drops for more than a few seconds.
function watchConnection() {
  const banner = h('div.offline', { role: 'status', hidden: true },
    'Connecting to the game server… If this does not go away, check your network or the databaseURL in js/config.js.');
  document.body.append(banner);
  let pending;
  onValue(ref(db, '.info/connected'), (snap) => {
    clearTimeout(pending);
    if (snap.val() === true) banner.hidden = true;
    else pending = setTimeout(() => { banner.hidden = false; }, 4000);
  });
}

main();
