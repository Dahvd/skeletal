// Procedural soil, seen from above. The specimen lies flat and each brush sweeps more of
// this dirt away; it is the same dirt every time, so the colour never changes between brushes.

import { rngFrom } from './seed.js';
import { CANVAS_W, CANVAS_H } from './image.js';

const SOIL = ['#a8865f', '#9a7852', '#b39168', '#8c6c49', '#a07d57', '#bf9f75'];

function makeCanvas() {
  const c = document.createElement('canvas');
  c.width = CANVAS_W;
  c.height = CANVAS_H;
  return c;
}

const cache = new Map();

/** The dirt covering the specimen. `layerIndex` is accepted for compatibility and ignored. */
// eslint-disable-next-line no-unused-vars
export function strataTexture(seed, layerIndex) {
  if (cache.has(seed)) return cache.get(seed);
  const rng = rngFrom(seed, 'soil');
  const c = makeCanvas();
  const ctx = c.getContext('2d');

  ctx.fillStyle = SOIL[0];
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Soft mottling: overlapping blotches of slightly different soils.
  for (let i = 0; i < 70; i++) {
    const x = rng() * CANVAS_W;
    const y = rng() * CANVAS_H;
    const r = 60 + rng() * 220;
    const col = SOIL[(rng() * SOIL.length) | 0];
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col + 'cc');
    g.addColorStop(1, col + '00');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Faint sweeps left by earlier brushing.
  ctx.lineCap = 'round';
  for (let i = 0; i < 40; i++) {
    const x = rng() * CANVAS_W;
    const y = rng() * CANVAS_H;
    const len = 80 + rng() * 160;
    const ang = -0.5 + rng() * 0.4;
    const bend = (rng() - 0.5) * 60;
    ctx.strokeStyle = rng() < 0.5 ? 'rgba(255,240,215,0.07)' : 'rgba(60,40,20,0.07)';
    ctx.lineWidth = 10 + rng() * 22;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (Math.cos(ang) * len) / 2, y + (Math.sin(ang) * len) / 2 + bend, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  // Pebbles, with a light edge so they sit on the surface.
  for (let i = 0; i < 160; i++) {
    const px = rng() * CANVAS_W;
    const py = rng() * CANVAS_H;
    const r = 2 + rng() * 9;
    const rot = rng() * Math.PI;
    const sq = 0.55 + rng() * 0.45;
    const shade = (90 + rng() * 60) | 0;
    ctx.fillStyle = `rgba(${shade},${(shade * 0.82) | 0},${(shade * 0.62) | 0},${0.35 + rng() * 0.35})`;
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * sq, rot, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,245,225,0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Grain.
  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = rng() < 0.5 ? 'rgba(255,240,210,0.12)' : 'rgba(40,25,12,0.13)';
    ctx.fillRect(rng() * CANVAS_W, rng() * CANVAS_H, 2, 2);
  }

  cache.set(seed, c);
  if (cache.size > 8) cache.delete(cache.keys().next().value);
  return c;
}

/** Floor of the excavation pit, shown behind the specimen where rock is cleared. */
export function pitTexture(seed) {
  const rng = rngFrom(seed, 'pit');
  const c = makeCanvas();
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(CANVAS_W / 2, CANVAS_H / 2, 100, CANVAS_W / 2, CANVAS_H / 2, 750);
  g.addColorStop(0, '#5a4532');
  g.addColorStop(1, '#3a2b1f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  for (let i = 0; i < 3000; i++) {
    ctx.fillStyle = rng() < 0.5 ? 'rgba(255,230,190,0.05)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(rng() * CANVAS_W, rng() * CANVAS_H, 2, 2);
  }
  return c;
}
