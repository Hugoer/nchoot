// The host runs the game. Its browser keeps the quiz (with the correct answers), decides when
// each question starts and ends, scores the answers and publishes the state everybody else renders.
import {
  db, uid, ref, set, update, remove, onValue, serverTimestamp, serverNow, explain, EMULATOR,
} from './fb.js';
import {
  h, screen, toast, fatal, topbar, timer, setTimer, optionTile, questionHead, rich, field,
  leaderboard, podium, reviewList, goHome, onTick, safeUrl, countdownView,
} from './ui.js';
import { defaultQuizUrl } from './settings.js';
import { play, loop, stopLoop, preload } from './sound.js';

const KEY = 'nchoot.host';
const GRACE = 1000; // ms: answers that reach the server up to 1 s after the timer still count
const MAX_POINTS = 1000; // a correct answer is worth 500–1000 points, more the faster it is
const COUNTDOWN = 5000; // ms of 5-4-3-2-1 before the first question (matches countdown.mp3)

let pin;
let game; // { title, duration, shuffle, source: [...], questions: [...] }
let room = null; // latest snapshot of rooms/{pin}
let ending = null; // "gameNo:question" being closed, so a question is never scored twice
let busy = false;
let ticks = { key: null, last: null, up: false }; // countdown beeps already played for this question

export const hasSession = () => !!sessionStorage.getItem(KEY);

export function resume() {
  const saved = JSON.parse(sessionStorage.getItem(KEY));
  run(saved.pin, saved.game);
}

// ---------- Quiz file ----------

export function parseQuiz(json) {
  const list = Array.isArray(json) ? json : json?.questions;
  if (!Array.isArray(list) || !list.length) throw new Error('The file has no "questions" array.');
  const problems = [];
  const questions = list.map((q, i) => {
    const n = i + 1;
    const text = q?.question ?? q?.text;
    const options = q?.answers ?? q?.options;
    const correct = q?.correctAnswerIndex ?? q?.answer;
    if (typeof text !== 'string' || !text.trim()) problems.push(`Question ${n}: "question" is missing.`);
    if (!Array.isArray(options) || options.length < 2 || options.length > 6) {
      problems.push(`Question ${n}: "answers" needs 2 to 6 items.`);
    } else if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) {
      problems.push(`Question ${n}: "correctAnswerIndex" must be a number from 0 to ${options.length - 1}.`);
    }
    return {
      text: String(text ?? ''),
      options: Array.isArray(options) ? options.map(String) : [],
      correct,
      topic: String(q?.topic ?? ''),
      mdnUrl: String(q?.mdnUrl ?? q?.mdn ?? ''),
      availability: String(q?.availability ?? ''),
    };
  });
  if (problems.length) throw new Error(problems.slice(0, 4).join('\n'));
  return { title: String(json?.title || 'Quiz'), questions };
}

function prepare(q, shuffle) {
  const order = q.options.map((_, i) => i);
  if (shuffle) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  }
  return {
    ...q,
    options: order.map((i) => q.options[i]),
    correct: order.indexOf(q.correct),
    correctText: q.options[q.correct],
  };
}

// ---------- Setup screen ----------

export function setup() {
  let quiz = null;
  const status = h('div.quiz-status', {}, 'Loading the default quiz…');
  const err = h('p.error', { role: 'alert' });
  const file = h('input', {
    type: 'file',
    accept: '.json,application/json',
    onchange: async () => {
      const f = file.files[0];
      if (!f) return;
      try {
        use(parseQuiz(JSON.parse(await f.text())), f.name);
      } catch (e) {
        quiz = null;
        create.disabled = true;
        status.textContent = 'No quiz loaded.';
        err.textContent = e instanceof SyntaxError ? `${f.name} is not valid JSON.` : e.message;
      }
    },
  });
  const seconds = h('select', {}, [10, 15, 20, 30, 45, 60].map((s) => h('option', { value: String(s) }, `${s} seconds`)));
  seconds.value = '20';
  const shuffle = h('input', { type: 'checkbox', checked: true });
  const create = h('button.btn.primary.big', {
    disabled: true,
    onclick: () => createGame(quiz, Number(seconds.value) * 1000, shuffle.checked, create),
  }, 'Create game');

  function use(q, source) {
    quiz = q;
    err.textContent = '';
    status.replaceChildren(h('strong', {}, q.title), h('span.muted', {}, ` · ${q.questions.length} questions · ${source}`));
    create.disabled = false;
  }

  screen('h-setup', () => ({
    el: h('main.wrap.narrow.enter', {},
      topbar(h('button.btn.ghost.small', { onclick: goHome }, 'Back')),
      h('h1', {}, 'Host a game'),
      h('section.card.stack', {},
        h('span.label', {}, 'Quiz'),
        status,
        h('label.file', {}, file, h('span.btn.ghost.small', {}, 'Choose a quiz JSON file…')),
        err),
      h('section.card.stack', {},
        field('Time per question', seconds),
        h('label.check', {}, shuffle, h('span', {}, 'Shuffle the order of the answers'))),
      create),
  }));

  if (!defaultQuizUrl) {
    status.textContent = 'Choose a quiz JSON file.';
    return;
  }
  fetch(defaultQuizUrl, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((json) => { if (!quiz) use(parseQuiz(json), defaultQuizUrl.split('/').pop()); })
    .catch((e) => {
      console.warn('Default quiz not loaded:', e);
      if (!quiz) status.textContent = 'Choose a quiz JSON file.';
    });
}

async function createGame(quiz, duration, shuffle, btn) {
  btn.disabled = true;
  btn.textContent = 'Creating…';
  const g = {
    title: quiz.title,
    duration,
    shuffle,
    source: quiz.questions,
    questions: quiz.questions.map((q) => prepare(q, shuffle)),
  };
  try {
    const p = await createRoom(g);
    sessionStorage.setItem(KEY, JSON.stringify({ pin: p, game: g }));
    run(p, g);
  } catch (e) {
    console.error(e);
    toast(explain(e));
    btn.disabled = false;
    btn.textContent = 'Create game';
  }
}

// The rules only let you create a room that doesn't exist yet, so a taken PIN fails and we try another.
async function createRoom(g) {
  let lastError;
  for (let i = 0; i < 12; i++) {
    const p = String(1000 + Math.floor(Math.random() * 9000));
    try {
      await set(ref(db, `rooms/${p}`), {
        host: uid,
        title: g.title,
        total: g.questions.length,
        gameNo: 1,
        createdAt: serverTimestamp(),
        state: { phase: 'lobby' },
      });
      return p;
    } catch (e) {
      lastError = e;
      if (!/PERMISSION_DENIED/i.test(e.message)) throw e;
    }
  }
  throw lastError;
}

// ---------- Running the game ----------

function run(p, g) {
  pin = p;
  game = g;
  preload('lobby', 'join', 'countdown', 'question', 'tick', 'timeup', 'reveal', 'final');
  onValue(ref(db, `rooms/${pin}`), (snap) => {
    room = snap.val();
    if (!room) {
      sessionStorage.removeItem(KEY);
      goHome();
      return;
    }
    if (room.host !== uid) {
      sessionStorage.removeItem(KEY);
      fatal('This game belongs to another tab', 'Create a new game to continue.');
      return;
    }
    render();
    autoEnd();
  }, (e) => fatal('Lost access to the game', explain(e)));
  onTick(autoEnd);
  onTick(timerSounds);
}

const gameNo = () => room?.gameNo || 1;
const joinUrl = () => `${location.origin}${location.pathname}?pin=${pin}${EMULATOR ? '&emulator' : ''}`;

function players() {
  return Object.entries(room?.players || {})
    .map(([id, p]) => ({ uid: id, name: p.name, online: p.online !== false, joinedAt: p.joinedAt || 0 }))
    .sort((a, b) => a.joinedAt - b.joinedAt);
}

const onTime = (a, round) => !!(a && round && typeof a.at === 'number'
  && a.at <= round.startedAt + round.duration + GRACE);

// Scores are recomputed from every stored answer, so reloading the host tab can't double-count.
function computeScores(upTo) {
  const list = players();
  const scores = {};
  for (const p of list) scores[p.uid] = { score: 0, rank: 0, last: { answered: false, correct: false, points: 0 } };
  for (let i = 0; i <= upTo; i++) {
    const round = room.rounds?.[i];
    if (!round) continue;
    const answers = room.answers?.[i] || {};
    const correct = game.questions[i].correct;
    for (const p of list) {
      const a = answers[p.uid];
      const ok = onTime(a, round) && a.choice === correct;
      const t = ok ? Math.min(1, Math.max(0, (a.at - round.startedAt) / round.duration)) : 1;
      const points = ok ? Math.round(MAX_POINTS * (1 - t / 2)) : 0;
      scores[p.uid].score += points;
      if (i === upTo) scores[p.uid].last = { answered: !!a, correct: ok, points };
    }
  }
  const sorted = Object.values(scores).sort((a, b) => b.score - a.score);
  sorted.forEach((s, i) => {
    s.rank = i > 0 && s.score === sorted[i - 1].score ? sorted[i - 1].rank : i + 1;
  });
  return scores;
}

function ranking(scores, limit = Infinity) {
  const names = room.players || {};
  return Object.entries(scores)
    .map(([id, s]) => ({ uid: id, name: names[id]?.name || '?', score: s.score, rank: s.rank }))
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
    .slice(0, limit);
}

const publicQuestion = (q) => ({ text: q.text, options: q.options, topic: q.topic || '' });

async function startCountdown() {
  if (busy) return;
  busy = true;
  try {
    await update(ref(db, `rooms/${pin}`), {
      state: { phase: 'countdown', startedAt: serverTimestamp(), duration: COUNTDOWN },
    });
  } catch (e) {
    toast(explain(e));
  } finally {
    busy = false;
  }
}

async function startQuestion(i) {
  if (busy) return;
  busy = true;
  const q = game.questions[i];
  try {
    await update(ref(db, `rooms/${pin}`), {
      [`rounds/${i}`]: { startedAt: serverTimestamp(), duration: game.duration },
      state: {
        phase: 'question', q: i, question: publicQuestion(q), startedAt: serverTimestamp(), duration: game.duration,
      },
    });
  } catch (e) {
    toast(explain(e));
  } finally {
    busy = false;
  }
}

async function endQuestion(i) {
  const tag = `${gameNo()}:${i}`;
  if (ending === tag) return;
  ending = tag;
  const q = game.questions[i];
  const round = room.rounds?.[i];
  const counts = q.options.map(() => 0);
  for (const a of Object.values(room.answers?.[i] || {})) {
    if (onTime(a, round) && counts[a.choice] !== undefined) counts[a.choice]++;
  }
  const scores = computeScores(i);
  try {
    await update(ref(db, `rooms/${pin}`), {
      scores,
      state: {
        phase: 'reveal', q: i, question: publicQuestion(q), correct: q.correct, counts, leaderboard: ranking(scores, 5),
        mdnUrl: safeUrl(q.mdnUrl), // only sent with the reveal: the URL could give the answer away
      },
    });
  } catch (e) {
    ending = null;
    toast(explain(e));
  }
}

// Ends the question when the time is up or when every connected player has answered.
// After the countdown, shows the first question.
function autoEnd() {
  const st = room?.state;
  if (st?.phase === 'countdown') {
    if (typeof st.startedAt === 'number' && serverNow() >= st.startedAt + st.duration) startQuestion(0);
    return;
  }
  if (!st || st.phase !== 'question' || ending === `${gameNo()}:${st.q}`) return;
  const answers = room.answers?.[st.q] || {};
  const online = players().filter((p) => p.online);
  const allIn = online.length > 0 && online.every((p) => answers[p.uid]);
  const timeUp = typeof st.startedAt === 'number' && serverNow() >= st.startedAt + st.duration + GRACE;
  if (allIn || timeUp) endQuestion(st.q);
}

// A tick for each of the last 5 seconds, then the time-up sound.
function timerSounds() {
  const st = room?.state;
  if (st?.phase !== 'question' || typeof st.startedAt !== 'number') return;
  const key = `${gameNo()}:${st.q}`;
  if (ticks.key !== key) ticks = { key, last: null, up: false };
  const left = st.startedAt + st.duration - serverNow();
  const second = Math.ceil(left / 1000);
  if (left > 0 && second <= 5 && second !== ticks.last) {
    ticks.last = second;
    play('tick');
  }
  if (left <= 0 && !ticks.up) {
    ticks.up = true;
    stopLoop();
    play('timeup');
  }
}

async function next() {
  const i = room.state.q + 1;
  if (i < game.questions.length) await startQuestion(i);
  else await finish();
}

async function finish() {
  if (busy) return;
  busy = true;
  const scores = computeScores(game.questions.length - 1);
  const review = game.questions.map((q, i) => {
    const round = room.rounds?.[i];
    const right = Object.values(room.answers?.[i] || {})
      .filter((a) => onTime(a, round) && a.choice === q.correct).length;
    return {
      text: q.text, answer: q.correctText, topic: q.topic || '', availability: q.availability || '',
      mdnUrl: safeUrl(q.mdnUrl), right,
    };
  });
  try {
    await update(ref(db, `rooms/${pin}`), {
      scores,
      state: { phase: 'end', leaderboard: ranking(scores), review, players: Object.keys(scores).length },
    });
  } catch (e) {
    toast(explain(e));
  } finally {
    busy = false;
  }
}

async function playAgain() {
  game = { ...game, questions: game.source.map((q) => prepare(q, game.shuffle)) };
  sessionStorage.setItem(KEY, JSON.stringify({ pin, game }));
  ending = null;
  try {
    await update(ref(db, `rooms/${pin}`), {
      gameNo: gameNo() + 1, answers: null, rounds: null, scores: null, state: { phase: 'lobby' },
    });
  } catch (e) {
    toast(explain(e));
  }
}

// Back to the lobby with the same PIN and players; scores are wiped and answers reshuffled.
async function restartGame() {
  const midGame = room?.state?.phase !== 'end';
  if (midGame && !confirm('Restart the game? Scores are reset and everyone goes back to the lobby.')) return;
  await playAgain();
}

async function closeGame() {
  if (!confirm('Cancel this game for everyone? Players will see that the game has ended.')) return;
  sessionStorage.removeItem(KEY);
  try { await remove(ref(db, `rooms/${pin}`)); } catch (e) { console.warn(e); }
  goHome();
}

// ---------- Screens ----------

// Host-only header: these controls never appear on players' screens.
function hostBar(label, { restart = true } = {}) {
  return topbar(
    h('span.muted', {}, label),
    restart && h('button.btn.ghost.small', { onclick: restartGame, title: 'Back to the lobby with the same players' }, 'Restart'),
    h('button.btn.ghost.small.danger', { onclick: closeGame, title: 'End the game for everyone' }, 'Cancel game'),
  );
}

function render() {
  const st = room.state || { phase: 'lobby' };
  const g = gameNo();
  if (st.phase === 'lobby') screen(`h-lobby-${g}`, buildLobby, room);
  else if (st.phase === 'countdown') screen(`h-cd-${g}`, buildCountdown, room);
  else if (st.phase === 'question') screen(`h-q-${g}-${st.q}`, buildQuestion, room);
  else if (st.phase === 'reveal') screen(`h-r-${g}-${st.q}`, buildReveal, room);
  else screen(`h-end-${g}`, buildEnd, room);
}

function qrCode(url) {
  if (typeof window.qrcode !== 'function') return null;
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    return h('div.qr', { html: qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true }), title: url });
  } catch {
    return null;
  }
}

function buildLobby() {
  const url = joinUrl();
  const list = h('div.chips');
  const chips = new Map();
  const count = h('span.count');
  const start = h('button.btn.primary.big', {
    onclick: async () => { start.disabled = true; await startCountdown(); start.disabled = false; },
  }, 'Start game');
  const copy = h('button.btn.on-primary.small', {
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(url);
        copy.textContent = 'Link copied';
      } catch {
        prompt('Copy this link:', url);
      }
    },
  }, 'Copy invite link');
  const empty = h('p.muted', {}, 'Waiting for players to join…');
  let primed = false; // no join sound for players already there when the screen opens
  loop('lobby');

  const el = h('main.wrap.enter', {},
    hostBar(game.title, { restart: false }),
    h('section.join', {},
      h('div.join-text', {},
        h('span.label', {}, 'Go to'),
        h('div.join-url', {}, `${location.host}${location.pathname}`),
        h('span.label', {}, 'and enter the game PIN'),
        h('div.pin', {}, pin),
        copy),
      qrCode(url)),
    h('section.stack', {},
      h('div.row', {}, h('h2', {}, 'Players ', count), start),
      list));

  return {
    el,
    refresh() {
      const ps = players();
      count.textContent = ps.length;
      for (const p of ps) {
        if (!chips.has(p.uid)) {
          const chip = h('span.chip');
          chips.set(p.uid, chip);
          list.append(chip);
          if (primed) play('join');
        }
        const chip = chips.get(p.uid);
        chip.textContent = p.name;
        chip.classList.toggle('away', !p.online);
        chip.title = p.online ? '' : 'Disconnected';
      }
      for (const [id, chip] of chips) {
        if (!room.players?.[id]) { chip.remove(); chips.delete(id); }
      }
      if (!ps.length) list.replaceChildren(empty);
      else empty.remove();
      start.disabled = busy || ps.length === 0;
      primed = true;
    },
  };
}

function buildCountdown(r) {
  const st = r.state;
  const end = st.startedAt + st.duration;
  stopLoop();
  if (end - serverNow() > COUNTDOWN - 500) play('countdown');
  const secs = game.duration / 1000;
  const { el, num } = countdownView(end, st.duration, hostBar(`PIN ${pin}`),
    `${game.title} · ${game.questions.length} questions · ${secs} seconds each`);
  return { el, refresh(cur) { num.dataset.end = cur.state.startedAt + cur.state.duration; } };
}

function buildQuestion(r) {
  const st = r.state;
  const q = game.questions[st.q];
  loop('question');
  const t = timer(st.startedAt + st.duration, st.duration);
  const answered = h('strong');
  const el = h('main.wrap.enter', {},
    hostBar(`PIN ${pin}`),
    questionHead(st.q, game.questions.length, q.topic),
    t,
    h('h1.question', {}, rich(q.text)),
    h('div.options', {}, q.options.map((o, i) => optionTile(i, o))),
    h('div.row', {},
      h('p.muted', {}, answered, ' answered'),
      h('button.btn.ghost', { onclick: () => endQuestion(st.q) }, 'End question now')));
  return {
    el,
    refresh(cur) {
      const s = cur.state;
      setTimer(t, s.startedAt + s.duration, s.duration);
      const n = Object.keys(cur.answers?.[s.q] || {}).length;
      answered.textContent = `${n} / ${players().filter((p) => p.online).length}`;
    },
  };
}

function buildReveal(r) {
  const st = r.state;
  const q = game.questions[st.q];
  stopLoop();
  play('reveal');
  const counts = st.counts || [];
  const max = Math.max(1, ...counts.map((c) => c || 0));
  const last = st.q + 1 >= game.questions.length;
  const nextBtn = h('button.btn.primary.big', {
    onclick: async () => { nextBtn.disabled = true; await next(); nextBtn.disabled = false; },
  }, last ? 'Show final results' : 'Next question');
  const board = st.leaderboard || [];
  const el = h('main.wrap.enter', {},
    hostBar(`PIN ${pin}`),
    questionHead(st.q, game.questions.length, q.topic),
    h('h1.question', {}, rich(q.text)),
    h('div.options', {}, q.options.map((o, i) => optionTile(i, o, {
      class: i === q.correct ? 'correct' : 'dim',
      extra: [
        i === q.correct && h('span.check', { 'aria-label': 'Correct answer' }, '✓'),
        h('span.votes', { title: 'Answers' }, counts[i] || 0),
        h('span.bar', { style: `--w:${(counts[i] || 0) / max}` }),
      ],
    }))),
    h('div.split', {},
      h('section.stack', {},
        h('h2', {}, 'Top players'),
        board.length ? leaderboard(board) : h('p.muted', {}, 'No players yet.')),
      h('div.next', {}, nextBtn)));
  return { el };
}

function buildEnd(r) {
  const st = r.state;
  stopLoop();
  play('final');
  const board = st.leaderboard || [];
  const tie = board.length > 1 && board[1].rank === 1;
  let headline = 'Game over';
  if (board.length) headline = tie ? "It's a tie at the top!" : `${board[0].name} wins!`;
  const el = h('main.wrap.enter', {},
    hostBar(game.title),
    h('section.final', {}, h('span.label', {}, 'Final results'), h('h1', {}, headline)),
    board.length && podium(board),
    board.length && leaderboard(board),
    h('h2', {}, 'Answers and links to learn more'),
    reviewList(st.review || [], st.players || 0),
    h('div.row', {},
      h('button.btn.primary', { onclick: playAgain }, 'Play again with the same players'),
      h('button.btn.ghost', { onclick: closeGame }, 'Close game')));
  return { el };
}
