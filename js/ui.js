// Small DOM helpers and the pieces of UI shared by the host and the players.
import { serverNow, EMULATOR } from './fb.js';
import { isMuted, setMuted } from './sound.js';

const appEl = document.getElementById('app');
const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'type', 'hidden']);
export const LETTERS = 'ABCDEF';

/** h('div.card', { onclick }, 'text', child) → element. Text is always inserted as text, never HTML. */
export function h(tag, props, ...kids) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.classList.add(...classes);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.classList.add(...String(v).split(/\s+/).filter(Boolean));
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style') el.style.cssText = v;
    else if (PROPS.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false)
    .map((k) => (k instanceof Node ? k : document.createTextNode(String(k)))));
  return el;
}

let mounted = { key: null, view: null };
/**
 * Shows a screen. `build(data)` runs only when `key` changes and returns { el, refresh? };
 * `refresh(data)` runs on every call, to update the parts that change (counters, lists).
 */
export function screen(key, build, data) {
  if (mounted.key !== key) {
    const view = build(data);
    appEl.replaceChildren(view.el);
    mounted = { key, view };
    window.scrollTo(0, 0);
    view.el.querySelector('[autofocus]')?.focus();
  }
  mounted.view.refresh?.(data);
}

const tickers = new Set();
export const onTick = (fn) => tickers.add(fn);
setInterval(() => {
  const now = serverNow();
  for (const el of appEl.querySelectorAll('.timer[data-end]')) {
    const end = Number(el.dataset.end);
    const total = Number(el.dataset.total);
    if (!end) continue;
    const left = Math.max(0, end - now);
    el.style.setProperty('--p', total ? Math.min(1, left / total) : 0);
    el.querySelector('.timer-num').textContent = Math.min(Math.ceil(left / 1000), Math.round(total / 1000));
    el.classList.toggle('urgent', left <= 5000);
  }
  for (const el of appEl.querySelectorAll('.countdown-num[data-end]')) {
    const left = Number(el.dataset.end) - now;
    if (!Number.isFinite(left)) continue;
    const text = left > 0 ? String(Math.min(Number(el.dataset.max), Math.ceil(left / 1000))) : 'Go!';
    if (el.textContent !== text) {
      el.textContent = text;
      el.classList.remove('beat');
      void el.offsetWidth; // restart the animation
      el.classList.add('beat');
    }
  }
  for (const fn of tickers) {
    try { fn(); } catch (e) { console.error(e); }
  }
}, 100);

export function timer(end, total) {
  const el = h('div.timer', { role: 'timer', 'aria-label': 'Time left' },
    h('div.timer-track', {}, h('div.timer-fill')), h('span.timer-num', {}, Math.round(total / 1000)));
  setTimer(el, end, total);
  return el;
}
export function setTimer(el, end, total) {
  el.dataset.end = Number.isFinite(end) ? end : '';
  el.dataset.total = total;
}

let toastTimer;
export function toast(message) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = h('div.toast', { role: 'alert' });
    document.body.append(el);
  }
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 7000);
}

export function fatal(title, message) {
  screen(`fatal:${title}`, () => ({
    el: h('main.wrap.narrow', {}, topbar(),
      h('section.card.stack', {},
        h('h1', {}, title),
        h('p', {}, message),
        h('button.btn.primary', { onclick: goHome }, 'Back to start'))),
  }));
}

export const baseUrl = () => location.pathname + (EMULATOR ? '?emulator' : '');
export function goHome() { location.href = baseUrl(); }

export const fmt = (n) => Number(n || 0).toLocaleString('en-US');
export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
export const safeUrl = (u) => (/^https:\/\//i.test(u || '') ? u : '');

// Shows code-looking tokens (Iterator.zip(), :playing, @starting-style…) in monospace.
const CODE_RE = /(@[a-z][\w-]*(?:\([^)]*\))?|(?<![\w:]):[a-z][\w-]*(?:\([^)]*\))?|[A-Za-z_$][\w$.-]*\([^()\s]*\))/g;
export function rich(text) {
  const str = String(text ?? '');
  const out = [];
  let last = 0;
  for (const m of str.matchAll(CODE_RE)) {
    if (m.index > last) out.push(str.slice(last, m.index));
    out.push(h('code', {}, m[0]));
    last = m.index + m[0].length;
  }
  if (last < str.length) out.push(str.slice(last));
  return out;
}

export const field = (label, input) => h('label.field', {}, h('span.label', {}, label), input);

export const topbar = (...right) => h('header.topbar', {},
  h('div.brand', {}, h('span.mark', { 'aria-hidden': 'true' }, 'n'), 'nchoot'),
  h('div.topbar-right', {}, ...right, muteButton()));

const SPEAKER = '<path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor"/>';
const ICON_ON = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SPEAKER}<path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>`;
const ICON_OFF = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SPEAKER}<path d="m16 9 6 6"/><path d="m22 9-6 6"/></svg>`;

// Mute toggle, remembered on this device.
function muteButton() {
  const btn = h('button.btn.ghost.small.icon.mute', { type: 'button', 'aria-label': 'Mute sound' });
  const paint = () => {
    const m = isMuted();
    btn.innerHTML = m ? ICON_OFF : ICON_ON;
    btn.setAttribute('aria-pressed', String(m));
    btn.title = m ? 'Sound is off' : 'Sound is on';
  };
  btn.addEventListener('click', () => { setMuted(!isMuted()); paint(); });
  paint();
  return btn;
}

/** Big synced countdown (5-4-3-2-1) before the first question. `end` is in server time. */
export function countdownView(end, total, bar, subtitle) {
  const first = Math.max(1, Math.min(total / 1000, Math.ceil((end - serverNow()) / 1000)));
  const num = h('div.countdown-num.beat', { 'data-end': end, 'data-max': total / 1000, role: 'timer' }, String(first));
  const el = h('main.wrap', {}, bar,
    h('section.countdown', {},
      h('h1', {}, 'Get ready!'),
      h('div.countdown-ring', {}, num),
      h('p.muted', {}, subtitle)));
  return { el, num };
}

export function optionTile(i, text, opts = {}) {
  const { tag = 'div', extra = [], ...props } = opts;
  return h(`${tag}.opt.opt-${i}`, props,
    h('span.letter', {}, LETTERS[i]), h('span.txt', {}, rich(text)), ...extra);
}

export const questionHead = (q, total, topic) => h('div.qhead', {},
  h('span.qnum', {}, `Question ${q + 1} of ${total}`), topic && h('span.tag', {}, topic));

export function leaderboard(entries, me) {
  return h('ol.board', {}, entries.map((e) => h('li', { class: e.uid === me ? 'me' : null },
    h('span.rank', {}, e.rank), h('span.name', {}, e.name), h('span.pts', {}, fmt(e.score)))));
}

export function podium(entries) {
  return h('div.podium', {}, entries.slice(0, 3).map((e, i) => h(`div.step.p${i + 1}`, {},
    h('div.who', {}, h('div.name', {}, e.name), h('div.pts', {}, `${fmt(e.score)} pts`)),
    h('div.block', {}, ordinal(e.rank)))));
}

export function reviewList(review, players) {
  return h('ol.review', {}, review.map((r, i) => h('li', {},
    h('div.meta', {}, h('span', {}, `Question ${i + 1}`), r.topic && h('span.tag', {}, r.topic)),
    h('div.q', {}, rich(r.text)),
    h('div.a', {}, h('span.check', { 'aria-hidden': 'true' }, '✓'), h('span', {}, rich(r.answer))),
    h('div.foot', {},
      h('span.muted', {}, players ? `${r.right} of ${players} got it right` : ''),
      r.availability && h('span.avail', {}, r.availability)),
    safeUrl(r.mdnUrl) && h('a.mdn', { href: r.mdnUrl, target: '_blank', rel: 'noopener noreferrer' },
      'Read more on MDN ↗'))));
}
