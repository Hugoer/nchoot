// A player joins with a PIN and a nickname, renders whatever state the host publishes,
// and writes only two things: its own player entry and one answer per question.
import {
  db, uid, ref, get, set, update, onValue, onDisconnect, serverTimestamp, serverNow, explain,
} from './fb.js';
import {
  h, screen, toast, fatal, topbar, timer, setTimer, optionTile, questionHead, rich, field,
  leaderboard, podium, reviewList, fmt, ordinal, goHome, onTick, baseUrl, countdownView, safeUrl,
} from './ui.js';
import { play, preload } from './sound.js';

const KEY = 'nchoot.player';
let pin;
let name;
let room = null;
let local = null; // the answer just sent, shown before the database echoes it back
let unsubs = [];
let closed = false;

export const hasSession = () => !!sessionStorage.getItem(KEY);

// Nicknames are unique per game, ignoring upper/lower case and extra spaces. Each name is
// reserved under rooms/{pin}/names/{key}; the database rules refuse a name someone else holds,
// so two people can't take the same name even if they join at the same moment.
const nameKey = (n) => encodeURIComponent(n.normalize('NFC').toLowerCase()).replace(/\./g, '%2E');
class NameTaken extends Error {}

export function resume() {
  const saved = JSON.parse(sessionStorage.getItem(KEY));
  start(saved.pin, saved.name);
}

// ---------- Join screen ----------

export function join(prefill = '') {
  const pinIn = h('input.pin-input', {
    inputmode: 'numeric', autocomplete: 'off', maxlength: 4, placeholder: '0000', value: prefill,
    autofocus: !prefill,
  });
  const nameIn = h('input', {
    type: 'text', maxlength: 20, autocomplete: 'nickname', placeholder: 'Your name',
    value: localStorage.getItem('nchoot.name') || '', autofocus: !!prefill,
  });
  const err = h('p.error', { role: 'alert' });
  const btn = h('button.btn.primary.big', { type: 'submit' }, 'Join');

  async function submit(e) {
    e.preventDefault();
    const p = pinIn.value.replace(/\D/g, '');
    const n = nameIn.value.trim().replace(/\s+/g, ' ');
    if (p.length !== 4) { err.textContent = 'The game PIN has 4 digits.'; return; }
    if (!n) { err.textContent = 'Pick a nickname.'; return; }
    err.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Joining…';
    try {
      const hostSnap = await get(ref(db, `rooms/${p}/host`));
      if (!hostSnap.exists()) throw new Error(`There is no game with PIN ${p}. Check the number on the host's screen.`);
      await claimName(p, n);
      localStorage.setItem('nchoot.name', n);
      sessionStorage.setItem(KEY, JSON.stringify({ pin: p, name: n }));
      history.replaceState(null, '', baseUrl());
      start(p, n);
    } catch (ex) {
      err.textContent = ex instanceof NameTaken || ex.message.startsWith('There is no game') ? ex.message : explain(ex);
      if (ex instanceof NameTaken) nameIn.select();
      btn.disabled = false;
      btn.textContent = 'Join';
    }
  }

  screen('p-join', () => ({
    el: h('main.wrap.narrow.enter', {},
      topbar(h('button.btn.ghost.small', { onclick: goHome }, 'Back')),
      h('h1', {}, 'Join a game'),
      h('form.card.stack', { onsubmit: submit },
        field('Game PIN', pinIn),
        field('Nickname', nameIn),
        err,
        btn)),
  }));
}

async function claimName(p, n) {
  const key = nameKey(n);
  const taken = () => new NameTaken(`"${n}" is already playing in this game. Pick another nickname.`);
  const holder = (await get(ref(db, `rooms/${p}/names/${key}`))).val();
  if (holder && holder !== uid) throw taken();
  const changes = {
    [`names/${key}`]: uid,
    [`players/${uid}`]: { name: n, online: true, joinedAt: serverTimestamp() },
  };
  // Joining again from this tab under a new name frees the old one.
  const previous = (await get(ref(db, `rooms/${p}/players/${uid}/name`))).val();
  if (previous && nameKey(previous) !== key) changes[`names/${nameKey(previous)}`] = null;
  try {
    await update(ref(db, `rooms/${p}`), changes); // all or nothing
  } catch (e) {
    const now = (await get(ref(db, `rooms/${p}/names/${key}`)).catch(() => null))?.val();
    if (now && now !== uid) throw taken(); // someone took it a moment before us
    throw e;
  }
}

// ---------- Live game ----------

function start(p, n) {
  pin = p;
  name = n;
  preload('countdown', 'correct', 'wrong', 'final');
  const me = `rooms/${pin}/players/${uid}`;
  // Presence: mark this player offline if the tab closes or the connection drops.
  unsubs.push(onValue(ref(db, '.info/connected'), async (snap) => {
    if (snap.val() !== true || closed) return;
    try {
      await onDisconnect(ref(db, `${me}/online`)).set(false);
      await update(ref(db, me), { name, online: true });
    } catch (e) {
      console.warn(e);
    }
  }));
  unsubs.push(onValue(ref(db, `rooms/${pin}`), (snap) => {
    room = snap.val();
    render();
  }, (e) => fatal('Lost access to the game', explain(e))));
  onTick(() => { if (room?.state?.phase === 'question') render(); });
}

function stop() {
  unsubs.forEach((u) => u());
  unsubs = [];
  onDisconnect(ref(db, `rooms/${pin}/players/${uid}/online`)).cancel().catch(() => {});
}

async function leave() {
  stop();
  sessionStorage.removeItem(KEY);
  try {
    // Leaving frees the nickname for someone else.
    await update(ref(db, `rooms/${pin}`), { [`players/${uid}`]: null, [`names/${nameKey(name)}`]: null });
  } catch (e) { console.warn(e); }
  goHome();
}

const gameNo = () => room?.gameNo || 1;
const myAnswer = (st) => room.answers?.[st.q]?.[uid]
  ?? (local && local.game === gameNo() && local.q === st.q ? local : null);

function render() {
  if (closed) return;
  if (!room || !room.host) {
    closed = true;
    stop();
    sessionStorage.removeItem(KEY);
    screen('p-closed', () => ({
      el: h('main.wrap.narrow.enter', {}, topbar(),
        h('section.card.stack.center-text', {},
          h('h1', {}, 'This game has ended'),
          h('p.muted', {}, 'The host closed the room.'),
          h('button.btn.primary', { onclick: goHome }, 'Back to start'))),
    }));
    return;
  }
  const st = room.state || { phase: 'lobby' };
  const g = gameNo();
  if (st.phase === 'lobby') {
    screen(`p-lobby-${g}`, buildLobby, room);
  } else if (st.phase === 'countdown') {
    screen(`p-cd-${g}`, buildCountdown, room);
  } else if (st.phase === 'question') {
    const mine = myAnswer(st);
    const late = !mine && typeof st.startedAt === 'number' && serverNow() >= st.startedAt + st.duration;
    screen(`p-q-${g}-${st.q}-${mine ? 'sent' : late ? 'late' : 'open'}`, buildQuestion, room);
  } else if (st.phase === 'reveal') {
    screen(`p-r-${g}-${st.q}`, buildReveal, room);
  } else {
    screen(`p-end-${g}`, buildEnd, room);
  }
}

async function answer(q, choice) {
  const st = room?.state;
  if (!st || st.phase !== 'question' || st.q !== q || myAnswer(st)) return;
  local = { game: gameNo(), q, choice };
  render();
  try {
    await set(ref(db, `rooms/${pin}/answers/${q}/${uid}`), { choice, at: serverTimestamp() });
  } catch (e) {
    if (room?.state?.phase === 'question' && room.state.q === q && !room.answers?.[q]?.[uid]) {
      local = null;
      render();
      toast(explain(e));
    } else {
      toast('Too late: the question had already closed.');
    }
  }
}

const scoreChip = () => {
  const s = room.scores?.[uid];
  return s ? h('span.score-chip', {}, `${fmt(s.score)} pts`) : null;
};
const playerBar = () => topbar(h('span.name-chip', {}, name), scoreChip());

function buildLobby() {
  const count = h('p.muted');
  const el = h('main.wrap.narrow.enter', {},
    playerBar(),
    h('section.card.stack.center-text.lobby-me', {},
      h('span.label', {}, `Game ${pin}`),
      h('h1', {}, "You're in!"),
      h('p', {}, 'Keep this page open. The game starts when the host is ready.'),
      count),
    h('button.btn.ghost.small.leave', { onclick: leave }, 'Leave game'));
  return {
    el,
    refresh(r) {
      const n = Object.values(r.players || {}).filter((p) => p.online !== false).length;
      count.textContent = `${n} player${n === 1 ? '' : 's'} in the lobby`;
    },
  };
}

function buildQuestion(r) {
  const st = r.state;
  const mine = myAnswer(st);
  const late = !mine && serverNow() >= st.startedAt + st.duration;
  const t = timer(st.startedAt + st.duration, st.duration);
  let body;
  if (mine) {
    body = h('section.waiting.stack.center-text', {},
      h('h2', {}, 'Answer locked in'),
      optionTile(mine.choice, st.question.options[mine.choice]),
      h('p.muted', {}, 'Waiting for the others…'));
  } else if (late) {
    body = h('section.waiting.stack.center-text', {},
      h('h2', {}, "Time's up!"),
      h('p.muted', {}, 'Waiting for the results…'));
  } else {
    body = h('div.options.tap', {}, st.question.options.map((o, i) => optionTile(i, o, {
      tag: 'button', type: 'button', onclick: () => answer(st.q, i),
    })));
  }
  const el = h('main.wrap.narrow.enter', {},
    playerBar(),
    questionHead(st.q, r.total, st.question.topic),
    t,
    h('h1.question', {}, rich(st.question.text)),
    body);
  return {
    el,
    refresh(cur) { setTimer(t, cur.state.startedAt + cur.state.duration, cur.state.duration); },
  };
}

function buildCountdown(r) {
  const st = r.state;
  const end = st.startedAt + st.duration;
  if (end - serverNow() > st.duration - 500) play('countdown');
  const { el, num } = countdownView(end, st.duration, playerBar(), `Question 1 of ${r.total} is coming`);
  return { el, refresh(cur) { num.dataset.end = cur.state.startedAt + cur.state.duration; } };
}

function buildReveal(r) {
  const st = r.state;
  const me = r.scores?.[uid];
  const last = me?.last;
  if (me) play(last?.correct ? 'correct' : 'wrong');
  const total = Object.keys(r.scores || {}).length;
  let kind = 'none';
  let title = 'No answer';
  let sub = '+0 points';
  if (!me) { title = 'You joined mid-question'; sub = 'You will play the next one.'; }
  else if (last?.correct) { kind = 'good'; title = 'Correct!'; sub = `+${fmt(last.points)} points`; }
  else if (last?.answered) { kind = 'bad'; title = 'Not this time'; }
  const el = h('main.wrap.narrow.enter', {},
    playerBar(),
    questionHead(st.q, r.total, st.question.topic),
    h(`section.result.${kind}`, {}, h('h1', {}, title), h('p.pts', {}, sub)),
    h('section.stack', {},
      h('span.label', {}, 'Correct answer'),
      optionTile(st.correct, st.question.options[st.correct], { class: 'correct' })),
    me && h('section.standing', {},
      h('div', {}, h('span.label', {}, 'Total score'), h('div.stat-big', {}, fmt(me.score))),
      h('div', {}, h('span.label', {}, 'Rank'), h('div.stat-big', {}, ordinal(me.rank), h('small', {}, ` of ${total}`)))),
    safeUrl(st.mdnUrl) && h('a.btn.ghost.mdn-link', { href: st.mdnUrl, target: '_blank', rel: 'noopener noreferrer' },
      'Learn more on MDN ↗'),
    h('p.muted.center-text', {}, 'Next question in a moment…'));
  return { el };
}

function buildEnd(r) {
  const st = r.state;
  play('final');
  const me = r.scores?.[uid];
  const board = st.leaderboard || [];
  const el = h('main.wrap.narrow.enter', {},
    playerBar(),
    h('section.final', {},
      h('span.label', {}, 'Game over'),
      h('h1', {}, me ? `You finished ${ordinal(me.rank)}` : 'Final results'),
      me && h('p.muted', {}, `${fmt(me.score)} points · ${board.length} players`)),
    board.length && podium(board),
    board.length && leaderboard(board, uid),
    h('h2', {}, 'Answers and links to learn more'),
    reviewList(st.review || [], st.players || 0),
    h('button.btn.ghost', { onclick: leave }, 'Leave game'));
  return { el };
}
