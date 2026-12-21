// Procedural rock + sediment strata. Band geometry is identical for every layer (same
// seed stream); only the palette darkens with depth, so digging never makes the rock jump.

import { rngFrom } from './seed.js';
import { CANVAS_W, CANVAS_H } from './image.js';

const PALETTES = [
  ['#c9a878', '#b8915f', '#d6b98c', '#a88152', '#c2a06e'], // L1 topsoil + sand
  ['#a9825a', '#94704b', '#b48e64', '#836140', '#9c7850'], // L2 silt
  ['#8a6a4f', '#76593f', '#957459', '#6a4e38', '#7f6148'], // L3 clay
  ['#6e5a4b', '#5d4b3e', '#7a6656', '#4f3f34', '#665244'], // L4 shale
  ['#4f4540', '#433a35', '#5a504a', '#38302c', '#4a403b'], // L5 bedrock
];

function makeCanvas() {
  const c = document.createElement('canvas');
  c.width = CANVAS_W;
  c.height = CANVAS_H;
  return c;
}

/** One strata texture for a given 0-based layer index. */
export function strataTexture(seed, layerIndex) {
  const rng = rngFrom(seed, 'strata');
  const pal = PALETTES[Math.min(layerIndex, PALETTES.length - 1)];
  const c = makeCanvas();
  const ctx = c.getContext('2d');

  // Wavy horizontal bands.
  const tilt = (rng() - 0.5) * 120;
  let y = -60;
  let band = 0;
  while (y < CANVAS_H + 60) {
    const h = 40 + rng() * 110;
    const amp = 6 + rng() * 18;
    const freq = 0.004 + rng() * 0.01;
    const phase = rng() * Math.PI * 2;
    ctx.fillStyle = pal[(band + ((rng() * 2) | 0)) % pal.length];
    ctx.beginPath();
    for (let x = 0; x <= CANVAS_W; x += 20) {
      const yy = y + Math.sin(x * freq + phase) * amp + (x / CANVAS_W) * tilt;
      x === 0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy);
    }
    for (let x = CANVAS_W; x >= 0; x -= 20) {
      const yy = y + h + 40 + Math.sin(x * freq + phase + 1) * amp + (x / CANVAS_W) * tilt;
      ctx.lineTo(x, yy);
    }
    ctx.closePath();
    ctx.fill();
    // thin dark seam on top of each band
    ctx.strokeStyle = 'rgba(40,25,15,0.25)';
    ctx.lineWidth = 2;
    ctx.stroke();
    y += h;
    band++;
  }

  // Pebbles.
  const pebbles = 180;
  for (let i = 0; i < pebbles; i++) {
    const px = rng() * CANVAS_W;
    const py = rng() * CANVAS_H;
    const r = 2 + rng() * 10;
    ctx.fillStyle = `rgba(${(rng() * 60) | 0},${(rng() * 40 + 20) | 0},${(rng() * 30) | 0},${0.15 + rng() * 0.25})`;
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * (0.5 + rng() * 0.5), rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Grain speckle.
  const speck = 5000;
  for (let i = 0; i < speck; i++) {
    const light = rng() < 0.5;
    ctx.fillStyle = light ? 'rgba(255,240,210,0.12)' : 'rgba(30,20,10,0.14)';
    ctx.fillRect(rng() * CANVAS_W, rng() * CANVAS_H, 2, 2);
  }

  // Hairline cracks.
  ctx.strokeStyle = 'rgba(25,15,8,0.35)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    let cx = rng() * CANVAS_W;
    let cy = rng() * CANVAS_H;
    let ang = rng() * Math.PI * 2;
    ctx.lineWidth = 1 + rng() * 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 14; s++) {
      ang += (rng() - 0.5) * 1.1;
      cx += Math.cos(ang) * 18;
      cy += Math.sin(ang) * 18;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }
  return c;
}

/** Floor of the excavation pit, shown behind the specimen where rock is cleared. */
export function pitTexture(seed) {
  const rng = rngFrom(seed, 'pit');
  const c = makeCanvas();
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(CANVAS_W / 2, CANVAS_H / 2, 100, CANVAS_W / 2, CANVAS_H / 2, 750);
  g.addColorStop(0, '#45372b');
  g.addColorStop(1, '#2b2119');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  for (let i = 0; i < 3000; i++) {
    ctx.fillStyle = rng() < 0.5 ? 'rgba(255,230,190,0.05)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(rng() * CANVAS_W, rng() * CANVAS_H, 2, 2);
  }
  return c;
}
