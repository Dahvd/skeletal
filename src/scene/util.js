// Shared helpers for the dig-site scene: math, time of day and the layout.

export const TAU = Math.PI * 2;
// preview options (?hour=, ?act=) only in dev, so the live site always runs on real time
export const params = new URLSearchParams(import.meta.env.DEV ? window.location.search : '');
/** Preview one free-time activity every time, e.g. ?act=lunch (lunch, coffee, doze, rules, stakes). */
export const FORCE = params.get('act');

// --- small helpers ---------------------------------------------------------------

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export function mix(a, b, t) {
  const A = hex(a);
  const B = hex(b);
  return `rgb(${A.map((v, i) => Math.round(lerp(v, B[i], t))).join(',')})`;
}

// --- time of day -------------------------------------------------------------------

const SKY = [
  // hour, sky top, sky horizon
  [0, '#0f1830', '#28324e'],
  [5, '#1b2747', '#55536f'],
  [6.5, '#7091b8', '#f2c79a'],
  [9, '#8dbad5', '#f1dcb6'],
  [16, '#8dbad5', '#f1dcb6'],
  [18.5, '#5d71a0', '#f2a06a'],
  [20, '#2c3157', '#a5627a'],
  [21.5, '#0f1830', '#28324e'],
  [24, '#0f1830', '#28324e'],
];
export function skyAt(h) {
  for (let i = 1; i < SKY.length; i++) {
    if (h <= SKY[i][0]) {
      const [h0, t0, b0] = SKY[i - 1];
      const [h1, t1, b1] = SKY[i];
      const t = (h - h0) / (h1 - h0);
      return { top: mix(t0, t1, t), bottom: mix(b0, b1, t) };
    }
  }
  return { top: SKY[0][1], bottom: SKY[0][2] };
}
/** 0 in full day, 1 at night, ramping through dawn and dusk. */
export function nightness(h) {
  if (h < 5 || h >= 21.5) return 1;
  if (h < 7) return 1 - (h - 5) / 2;
  if (h < 18) return 0;
  if (h < 21.5) return (h - 18) / 3.5;
  return 1;
}
export function hourNow() {
  const forced = parseFloat(params.get('hour'));
  if (Number.isFinite(forced)) return clamp(forced, 0, 23.99);
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60;
}

// --- layout --------------------------------------------------------------------------

export const CLIP_HALF = 330; // half the clipboard's width plus a margin
export const CLIP_WALL = 316; // thrown things bounce off the clipboard's edges
export const CHAR = 1.45; // the archaeologist's size relative to the scenery

export function computeLayout(W, H) {
  const cx = W / 2;
  const leftEnd = cx - CLIP_HALF;
  const rightStart = cx + CLIP_HALF;
  const s = clamp(Math.min(H / 820, leftEnd / 360), 0.7, 1.25);
  const horizon = H * 0.56;
  const ground = H * 0.82; // the path the archaeologist walks on
  const tentX = 135 * s;
  const fireX = tentX + 190 * s;
  const seatX = fireX - 62 * s;
  const pitX = rightStart + 120 * s;
  const pitRx = 84 * s;
  const crateX = pitX + pitRx + 74 * s;
  const signX = W - 150 * s;
  // the practice pit he digs in the foreground when you switch to practice
  const prX = pitX + 20 * s;
  const prY = ground + 74 * s;
  return {
    W, H, s, cx, leftEnd, rightStart, horizon, ground, tentX, fireX, seatX, crateX, pitX, signX, pitRx, pitRy: 22 * s,
    prX, prY, prRx: 56 * s, prRy: 15 * s,
    bucketX: pitX - pitRx * 0.55, bucketY: ground - 18 * s, // his tool bucket, behind the pit
    shovelX: pitX + pitRx + 34 * s, // where the shovel stands when it's not in use
    rockX: W * 0.15, rockY: H * 0.93, // the lizard's rock
  };
}


export const pick = (list) => list[Math.floor(Math.random() * list.length)];
/** A speech bubble for him: a.say = say('Hi!') */
export const say = (text, dur = 2.6) => ({ text, left: dur });
/** Which side of the clipboard x is on: -1 left, 1 right. */
export const sideOf = (L, x) => (x < L.cx ? -1 : 1);
