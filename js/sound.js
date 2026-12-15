// Sound effects and music. Each sound is sounds/<name>.mp3; a missing file simply stays silent.
// Uses the Web Audio API: one unlock on the first tap works on every browser (iOS included),
// sounds can overlap, and muting fades a single master volume.
const KEY = 'nchoot.muted';
const LOOP_VOLUME = 0.6; // background music a bit quieter than the effects

let muted = localStorage.getItem(KEY) === '1';
let ctx = null;
let master = null;
const buffers = new Map();

function context() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 1;
  master.connect(ctx.destination);
  return ctx;
}

// Browsers only allow sound after the person has tapped or clicked the page.
function unlock() {
  const c = context();
  if (!c || c.state === 'running') return;
  c.resume().catch(() => {});
  const silence = c.createBufferSource(); // iOS needs a sound started inside the tap itself
  silence.buffer = c.createBuffer(1, 1, 22050);
  silence.connect(c.destination);
  silence.start();
}
for (const type of ['pointerdown', 'touchend', 'keydown']) {
  document.addEventListener(type, unlock, { capture: true, passive: true });
}

function load(name) {
  if (!buffers.has(name)) {
    buffers.set(name, fetch(`sounds/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((data) => (data && context() ? ctx.decodeAudioData(data) : null))
      .catch(() => null));
  }
  return buffers.get(name);
}

/** Downloads sounds ahead of time so they play without delay. */
export const preload = (...names) => names.forEach(load);

/** Plays a sound once. */
export async function play(name) {
  if (muted) return;
  const buffer = await load(name);
  if (!buffer || muted) return;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(master);
  src.start();
}

let current = null; // the background loop: { name, src?, gain? }
let token = 0;

/** Starts a background loop (stopping any other one). Keeps running while muted, at zero volume. */
export async function loop(name) {
  if (current?.name === name) return;
  stopLoop();
  const mine = ++token;
  current = { name };
  const buffer = await load(name);
  if (!buffer || mine !== token) return;
  const gain = ctx.createGain();
  gain.gain.value = LOOP_VOLUME;
  gain.connect(master);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  src.connect(gain);
  src.start();
  current = { name, src, gain };
}

/** Fades out the background loop. */
export function stopLoop() {
  token++;
  const old = current;
  current = null;
  if (!old?.src) return;
  const t = ctx.currentTime;
  old.gain.gain.setTargetAtTime(0, t, 0.1);
  old.src.stop(t + 0.5);
}

export const isMuted = () => muted;

export function setMuted(value) {
  muted = value;
  localStorage.setItem(KEY, value ? '1' : '0');
  if (master) master.gain.setTargetAtTime(value ? 0 : 1, ctx.currentTime, 0.03);
}
