// The dig site's scenery: landscape layers, the camp and dig props, and small live extras
// (campfire flames, lizard, camel, tumbleweeds, shooting stars).

import { TAU, mulberry, lerp, clamp, mix, skyAt, nightness, trench } from './util.js';

// --- background ----------------------------------------------------------------------

function dunePath(ctx, W, baseY, amp, seed, bottom) {
  const r = mulberry(seed);
  const waves = [0, 1, 2].map(() => ({ f: (1 + r() * 2) * (r() + 0.5), p: r() * TAU, a: r() }));
  ctx.beginPath();
  ctx.moveTo(0, bottom);
  for (let x = 0; x <= W + 10; x += 10) {
    let y = baseY;
    for (const w of waves) y -= Math.sin((x / W) * TAU * w.f * 0.6 + w.p) * amp * (0.4 + w.a * 0.6);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, bottom);
  ctx.closePath();
}

export function tentGeom(L) {
  const { tentX: x, ground: g, s } = L;
  const h = 175 * s;
  return { x, s, base: g - 6 * s, w: 240 * s, h, dw: 34 * s, dh: h * 0.66 };
}

/**
 * One side of the tent's roof as points from P to Q. dent ({side, u, half, d}): something hit
 * that side, so the canvas there is pushed in by d (or out, when it springs back past flat).
 */
function roofEdge(P, Q, side, dent, inside) {
  if (!dent || dent.side !== side || Math.abs(dent.d) < 0.2) return [Q];
  const ex = Q[0] - P[0];
  const ey = Q[1] - P[1];
  const len = Math.hypot(ex, ey);
  let nx = -ey / len;
  let ny = ex / len;
  if ((inside[0] - P[0]) * nx + (inside[1] - P[1]) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  const half = dent.half / len;
  const pts = [];
  for (let i = 1; i <= 28; i++) {
    const t = i / 28;
    const u = Math.abs(t - dent.u) / half;
    const f = u < 1 ? 0.5 + 0.5 * Math.cos(Math.PI * u) : 0;
    pts.push([P[0] + ex * t + nx * dent.d * f, P[1] + ey * t + ny * dent.d * f]);
  }
  return pts;
}

/** frontOnly: just the canvas walls (doorway left empty), drawn over him as he ducks in. */
export function drawTent(ctx, L, night, frontOnly = false, dent = null) {
  const { x, s, base, w, h, dw, dh } = tentGeom(L);
  const Lc = [x - w / 2, base];
  const A = [x, base - h];
  const Rc = [x + w / 2, base];
  const mid = [x, base - h / 3];
  const left = roofEdge(Lc, A, 'L', dent, mid);
  const right = roofEdge(A, Rc, 'R', dent, mid);
  if (!frontOnly) {
    ctx.fillStyle = 'rgba(60,35,15,0.25)';
    ctx.beginPath();
    ctx.ellipse(x + 12 * s, base + 4 * s, w * 0.58, 10 * s, 0, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = mix('#e4d6b8', '#6f6a7e', night * 0.7);
  ctx.beginPath();
  ctx.moveTo(...Lc);
  for (const p of [...left, ...right]) ctx.lineTo(...p);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = mix('#c4b28e', '#575368', night * 0.7);
  ctx.beginPath();
  ctx.moveTo(...A);
  for (const p of right) ctx.lineTo(...p);
  ctx.lineTo(x + w * 0.22, base);
  ctx.closePath();
  ctx.fill();
  // doorway: dark inside, or cut out of the front layer
  ctx.save();
  if (frontOnly) ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#3f2f21';
  ctx.beginPath();
  ctx.moveTo(x - dw, base + (frontOnly ? 30 * s : 0));
  ctx.lineTo(x - dw, base);
  ctx.lineTo(x, base - dh);
  ctx.lineTo(x + dw, base);
  ctx.lineTo(x + dw, base + (frontOnly ? 30 * s : 0));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // tied-back flap
  ctx.fillStyle = mix('#d7c7a5', '#625e72', night * 0.7);
  ctx.beginPath();
  ctx.moveTo(x - dw, base);
  ctx.lineTo(x, base - dh);
  ctx.lineTo(x - dw - 16 * s, base - dh * 0.3);
  ctx.closePath();
  ctx.fill();
  if (frontOnly) return;
  ctx.strokeStyle = '#6b5338';
  ctx.lineWidth = 3 * s;
  ctx.beginPath();
  ctx.moveTo(x, base - h);
  ctx.lineTo(x, base - h - 24 * s);
  ctx.stroke();
  ctx.fillStyle = '#a8432a';
  ctx.beginPath();
  ctx.moveTo(x, base - h - 24 * s);
  ctx.lineTo(x + 28 * s, base - h - 16 * s);
  ctx.lineTo(x, base - h - 8 * s);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,70,45,0.6)';
  ctx.lineWidth = 1.2 * s;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.3, base - h * 0.4);
  ctx.lineTo(x - w * 0.62, base + 2 * s);
  ctx.moveTo(x + w * 0.3, base - h * 0.4);
  ctx.lineTo(x + w * 0.62, base + 2 * s);
  ctx.stroke();
}

/** Stone ring, crossed logs and a log to sit on. Flames are drawn live. */
function drawCampfireBase(ctx, L, night) {
  const { fireX: x, seatX, ground: g, s } = L;
  ctx.fillStyle = 'rgba(60,35,15,0.22)';
  ctx.beginPath();
  ctx.ellipse(x, g + 3 * s, 30 * s, 6 * s, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = mix('#5e3d22', '#2e2630', night * 0.5);
  ctx.lineCap = 'round';
  ctx.lineWidth = 6 * s;
  ctx.beginPath();
  ctx.moveTo(x - 16 * s, g + 1 * s);
  ctx.lineTo(x + 14 * s, g - 7 * s);
  ctx.moveTo(x + 16 * s, g + 1 * s);
  ctx.lineTo(x - 14 * s, g - 7 * s);
  ctx.stroke();
  ctx.fillStyle = mix('#8d877e', '#47444f', night * 0.6);
  for (let i = 0; i < 7; i++) {
    const ang = Math.PI * (0.05 + (i / 6) * 0.9);
    ctx.beginPath();
    ctx.ellipse(x - Math.cos(ang) * 24 * s, g + 2 * s - Math.sin(ang) * 3 * s, 6 * s, 4 * s, 0, 0, TAU);
    ctx.fill();
  }
  // the seat log
  ctx.fillStyle = mix('#7a5130', '#3a3038', night * 0.5);
  ctx.beginPath();
  ctx.roundRect(seatX - 26 * s, g - 16 * s, 40 * s, 16 * s, 8 * s);
  ctx.fill();
  ctx.fillStyle = mix('#c79a64', '#5a4c50', night * 0.5);
  ctx.beginPath();
  ctx.ellipse(seatX + 13 * s, g - 8 * s, 5 * s, 8 * s, 0, 0, TAU);
  ctx.fill();
}

/** Work light on a tripod behind the pit; its head points down at the dig. */
export function lampGeom(L) {
  const { pitX, ground, s, pitRx, pitRy } = L;
  const baseX = pitX + pitRx * 0.45;
  const baseY = ground - pitRy - 12 * s; // just behind the trench
  const headX = baseX - 12 * s;
  const headY = baseY - 84 * s;
  return { baseX, baseY, headX, headY };
}

function drawLampStand(ctx, L, night) {
  const { s } = L;
  const { baseX, baseY, headX, headY } = lampGeom(L);
  ctx.strokeStyle = mix('#5b5650', '#2c2a33', night * 0.5);
  ctx.lineWidth = 2.5 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  // tripod legs and mast
  ctx.moveTo(baseX - 16 * s, baseY + 4 * s);
  ctx.lineTo(baseX, baseY - 26 * s);
  ctx.lineTo(baseX + 16 * s, baseY + 4 * s);
  ctx.moveTo(baseX, baseY + 6 * s);
  ctx.lineTo(baseX, baseY - 26 * s);
  ctx.lineTo(headX + 6 * s, headY + 6 * s);
  ctx.stroke();
  // cable trailing off to a little generator
  ctx.strokeStyle = 'rgba(30,26,24,0.6)';
  ctx.lineWidth = 1.5 * s;
  ctx.beginPath();
  ctx.moveTo(baseX, baseY + 4 * s);
  ctx.quadraticCurveTo(baseX + 20 * s, baseY - 2 * s, baseX + 34 * s, baseY - 10 * s);
  ctx.stroke();
  ctx.fillStyle = mix('#b0453a', '#4a2c33', night * 0.5);
  ctx.fillRect(baseX + 30 * s, baseY - 22 * s, 18 * s, 13 * s);
  ctx.fillStyle = 'rgba(20,18,16,0.5)';
  ctx.fillRect(baseX + 33 * s, baseY - 19 * s, 12 * s, 2.5 * s);
  // lamp head, angled down toward the pit
  ctx.save();
  ctx.translate(headX, headY);
  ctx.rotate(-0.6);
  ctx.fillStyle = mix('#e1b12c', '#5e5232', night * 0.4);
  ctx.beginPath();
  ctx.roundRect(-11 * s, -7 * s, 22 * s, 14 * s, 3 * s);
  ctx.fill();
  ctx.fillStyle = night > 0.3 ? '#fff3c4' : '#d8d2c0';
  ctx.fillRect(-11 * s, 4 * s, 22 * s, 3 * s);
  ctx.restore();
}

function drawPit(ctx, L, night) {
  const { s } = L;
  const T = trench(L);
  const { x, yb, yf, hb, hf, wall } = T;
  const sh = (c, k = 0.6) => mix(c, '#352f40', night * k);
  const poly = (pts) => {
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
    ctx.fill();
  };
  // the dug-over ground around the rim
  ctx.fillStyle = sh('#b98650');
  poly([[x - hb - 7 * s, yb - 4 * s], [x + hb + 7 * s, yb - 4 * s], [x + hf + 9 * s, yf + 5 * s], [x - hf - 9 * s, yf + 5 * s]]);
  // the opening, then the back wall (in layers, like your board), the side walls and the floor
  ctx.fillStyle = sh('#4e331d');
  poly([[x - hb, yb], [x + hb, yb], [x + hf, yf], [x - hf, yf]]);
  const [fbl, fbr, ffr, ffl] = T.floor;
  const bands = ['#8d5d33', '#7b4f2b', '#6b4426'];
  for (let i = 0; i < 3; i++) {
    const t0 = i / 3;
    const t1 = (i + 1) / 3;
    const at = (t, side) => [side < 0 ? lerp(x - hb, fbl[0], t) : lerp(x + hb, fbr[0], t), lerp(yb, yb + wall, t)];
    ctx.fillStyle = sh(bands[i]);
    poly([at(t0, -1), at(t0, 1), at(t1, 1), at(t1, -1)]);
  }
  ctx.fillStyle = sh('#5a3a20');
  poly([[x - hb, yb], fbl, ffl, [x - hf, yf]]);
  ctx.fillStyle = sh('#6a4526');
  poly([[x + hb, yb], fbr, ffr, [x + hf, yf]]);
  ctx.fillStyle = sh('#8a5f36');
  poly(T.floor);
  // the near rim's edge catching the light
  ctx.strokeStyle = sh('#d3a56c');
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.moveTo(x - hf, yf);
  ctx.lineTo(x + hf, yf);
  ctx.stroke();
}

export const STAKE_DOWN = 26; // a stake's height once it's hammered in, in layout units
export const STAKE_UP = 38; // ...and as it stands before he's set up the day's site

/** The trench's four corner stakes (live: he hammers them in). */
export function drawStakes(ctx, L, night, st, time) {
  const { s } = L;
  const T = trench(L);
  const tops = T.corners.map(([cx, cy], i) => {
    const k = i === 0 || i === 3 ? 0.9 : 1; // the back two, a touch smaller
    return [cx, cy - st.h[i] * s * k, k];
  });
  T.corners.forEach(([cx, cy], i) => {
    const [, ty, k] = tops[i];
    const hw = 2.2 * s * k;
    // a pale wooden stake, outlined so it shows against the dirt, with a twist of flagging tape
    ctx.fillStyle = mix('#dcb983', '#6a6070', night * 0.55);
    ctx.strokeStyle = mix('#5e3f22', '#2c2630', night * 0.5);
    ctx.lineWidth = 1 * s;
    ctx.beginPath();
    ctx.rect(cx - hw, ty, hw * 2, cy + 2 * s - ty);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = mix('#ee6a2a', '#7a4a48', night * 0.5);
    ctx.fillRect(cx - hw - 0.5 * s, ty + 1.5 * s * k, hw * 2 + s, 3 * s * k);
    ctx.beginPath();
    ctx.moveTo(cx + hw, ty + 2 * s * k);
    ctx.lineTo(cx + hw + 5 * s * k, ty + 6 * s * k + Math.sin(time * 3 + i) * s);
    ctx.lineTo(cx + hw + 3.5 * s * k, ty + 7.5 * s * k + Math.sin(time * 3 + i) * s);
    ctx.closePath();
    ctx.fill();
  });
}

function drawSign(ctx, L, night) {
  const { signX: x, s } = L;
  const base = L.ground - 34 * s; // planted a little further back than the path
  const w = 236 * s;
  const h = 136 * s;
  const top = base - 92 * s - h;
  ctx.fillStyle = 'rgba(60,35,15,0.22)';
  ctx.beginPath();
  ctx.ellipse(x + 6 * s, base + 2 * s, 26 * s, 5 * s, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = mix('#7a5631', '#3f3846', night * 0.6);
  ctx.fillRect(x - 6 * s, top + h - 4 * s, 12 * s, base - top - h + 4 * s);
  ctx.fillStyle = mix('#c2935c', '#5a5060', night * 0.6);
  ctx.strokeStyle = mix('#7a5631', '#3f3846', night * 0.6);
  ctx.lineWidth = 4 * s;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, top, w, h, 6 * s);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(122,86,49,0.35)';
  ctx.lineWidth = 1.5 * s;
  ctx.beginPath();
  ctx.moveTo(x - w / 2 + 6 * s, top + 34 * s);
  ctx.lineTo(x + w / 2 - 6 * s, top + 34 * s);
  ctx.stroke();
  const ink = mix('#3d2a17', '#1d1822', night * 0.5);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.font = `500 ${15 * s}px "IBM Plex Mono", monospace`;
  ctx.fillText('D I G   R U L E S', x, top + 24 * s);
  ctx.textAlign = 'left';
  // same typewriter face as the heading, shrunk if a rule would run off the board
  const fit = (px) => `500 ${px}px "IBM Plex Mono", monospace`;
  let px = 14 * s;
  ctx.font = fit(px);
  const widest = Math.max(...['Wrong guess? More brushing.', 'Five brushes, then'].map((t) => ctx.measureText(t).width));
  const room = w - 44 * s;
  if (widest > room) px *= room / widest;
  ctx.font = fit(px);
  // painted dots for bullets; a line without one continues the rule above it
  const lines = [[true, 'Name the animal.'], [true, 'Wrong guess? More brushing.'], [true, 'Five brushes, then'], [false, 'one last guess.']];
  lines.forEach(([dot, t], i) => {
    const ly = top + 50 * s + i * 21 * s;
    if (dot) {
      ctx.beginPath();
      ctx.arc(x - w / 2 + 19 * s, ly - 6 * s, 2.6 * s, 0, TAU);
      ctx.fill();
    }
    ctx.fillText(t, x - w / 2 + 30 * s, ly);
  });
}

/**
 * The landscape, in two cached layers so things can move between them (a camel on the far
 * dunes): 'far' = sky, sun/moon, mesas, the farthest dune; 'near' = everything in front.
 */
export function drawBackground(ctx, L, hour, part) {
  const { W, H, horizon, ground, s } = L;
  const night = nightness(hour);
  const sky = skyAt(hour);
  const layers = [
    { y: horizon + 6, amp: 14 * s, day: '#e7c08a', nite: '#3c3d5c', seed: 3 },
    { y: horizon + 50 * s, amp: 18 * s, day: '#e2b67b', nite: '#45435f', seed: 11 },
    { y: ground - 70 * s, amp: 12 * s, day: '#dcac6e', nite: '#4d4862', seed: 19 },
  ];
  if (part === 'near') {
    ctx.clearRect(0, 0, W, H);
    drawNear(ctx, L, night, layers);
    return;
  }
  const g = ctx.createLinearGradient(0, 0, 0, horizon + 40 * s);
  g.addColorStop(0, sky.top);
  g.addColorStop(1, sky.bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // stars
  if (night > 0.05) {
    const r = mulberry(7);
    ctx.fillStyle = `rgba(255,248,230,${0.85 * night})`;
    for (let i = 0; i < 160; i++) {
      const sz = r() < 0.1 ? 1.8 : 1;
      ctx.fillRect(r() * W, r() * horizon * 0.9, sz, sz);
    }
  }
  // sun or moon on an arc across the sky
  const dayT = (hour - 6) / 14; // 6:00 -> 20:00
  if (dayT > -0.05 && dayT < 1.05) {
    const sx = lerp(W * 0.08, W * 0.92, dayT);
    const sy = horizon - Math.sin(clamp(dayT, 0, 1) * Math.PI) * horizon * 0.72 + 10;
    const sun = mix('#fff4d6', '#ffb070', clamp(Math.abs(dayT - 0.5) * 2 - 0.4, 0, 1));
    const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, 90 * s);
    halo.addColorStop(0, 'rgba(255,240,200,0.55)');
    halo.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sx - 90 * s, sy - 90 * s, 180 * s, 180 * s);
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(sx, sy, 34 * s, 0, TAU);
    ctx.fill();
  }
  if (night > 0.3) {
    const mx = W * 0.8;
    const my = horizon * 0.28;
    ctx.fillStyle = `rgba(246,240,220,${night})`;
    ctx.beginPath();
    ctx.arc(mx, my, 24 * s, 0, TAU);
    ctx.fill();
    ctx.fillStyle = sky.top;
    ctx.beginPath();
    ctx.arc(mx + 10 * s, my - 6 * s, 21 * s, 0, TAU);
    ctx.fill();
  }

  // far mesas
  ctx.fillStyle = mix('#c99a7a', '#2f3350', night);
  ctx.beginPath();
  ctx.moveTo(0, horizon + 10);
  const mesas = [
    [0.02, 0.1, 60], [0.12, 0.2, 38], [0.6, 0.7, 70], [0.73, 0.78, 44], [0.88, 0.99, 56],
  ];
  for (const [a, b, mh] of mesas) {
    ctx.lineTo(W * a, horizon + 10);
    ctx.lineTo(W * a + 16 * s, horizon - mh * s);
    ctx.lineTo(W * b - 16 * s, horizon - mh * s);
    ctx.lineTo(W * b, horizon + 10);
  }
  ctx.lineTo(W, horizon + 10);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.fill();

  // the farthest dune
  ctx.fillStyle = mix(layers[0].day, layers[0].nite, night);
  dunePath(ctx, W, layers[0].y, layers[0].amp, layers[0].seed, H);
  ctx.fill();
}

function drawNear(ctx, L, night, layers) {
  const { W, H, horizon, ground, s } = L;
  for (const l of layers.slice(1)) {
    ctx.fillStyle = mix(l.day, l.nite, night);
    dunePath(ctx, W, l.y, l.amp, l.seed, H);
    ctx.fill();
  }
  // the working ground: flat where he walks
  const gg = ctx.createLinearGradient(0, ground - 40 * s, 0, H);
  gg.addColorStop(0, mix('#d4a266', '#4f4963', night));
  gg.addColorStop(1, mix('#c08a50', '#3e3a52', night));
  ctx.fillStyle = gg;
  ctx.beginPath();
  ctx.moveTo(0, ground - 30 * s);
  for (let x = 0; x <= W + 20; x += 20) ctx.lineTo(x, ground - 30 * s + Math.sin(x / 140) * 4 * s);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.fill();
  // sand speckle
  const r = mulberry(29);
  for (let i = 0; i < 900; i++) {
    const x = r() * W;
    const y = horizon + r() * (H - horizon);
    ctx.fillStyle = r() < 0.5 ? 'rgba(255,240,210,0.18)' : 'rgba(110,70,35,0.14)';
    ctx.fillRect(x, y, 2, 1.4);
  }
  // footpath
  ctx.fillStyle = mix('#dfb47a', '#57516b', night);
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.ellipse(W / 2, ground + 3 * s, W * 0.46, 7 * s, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;

  // scrub and rocks (the loose bones are live objects: you can pick them up)
  ctx.fillStyle = mix('#8f8a52', '#3d4250', night);
  for (const fx of [0.47, 0.8]) {
    const x = W * fx;
    const y = ground - 44 * s;
    for (let k = 0; k < 5; k++) {
      ctx.beginPath();
      ctx.ellipse(x + (k - 2) * 7 * s, y - Math.abs(k - 2) * -2 * s, 8 * s, 6 * s, 0, 0, TAU);
      ctx.fill();
    }
  }
  ctx.fillStyle = mix('#a98b6c', '#4a4658', night);
  for (const [fx, fy, rr] of [[0.15, 0.93, 9], [0.57, 0.9, 7], [0.9, 0.95, 11]]) {
    ctx.beginPath();
    ctx.ellipse(W * fx, H * fy, rr * s * 1.4, rr * s, 0, Math.PI, TAU);
    ctx.fill();
  }

  drawSign(ctx, L, night);
  drawPeg(ctx, L, night);
}

/** The tent (live, so a bone can dent it) and what stands in front of it. */
export function drawCamp(ctx, L, night, dent) {
  drawTent(ctx, L, night, false, dent);
  drawCampfireBase(ctx, L, night);
  drawLampStand(ctx, L, night);
  drawPit(ctx, L, night);
}

/** The peg near the dig-rules sign's bottom-right corner: he hangs the clipboard on it. */
export function signPeg(L) {
  const { signX: x, s } = L;
  return { x: x + 118 * s - 22 * s, y: L.ground - 34 * s - 92 * s - 12 * s };
}

/** A wooden peg sticking out of the sign (drawn again over a clipboard hung on it). */
export function drawPeg(ctx, L, night) {
  const { x, y } = signPeg(L);
  const s = L.s;
  ctx.fillStyle = 'rgba(40,25,10,0.3)';
  ctx.beginPath();
  ctx.ellipse(x + 1 * s, y + 1.5 * s, 2.8 * s, 2.3 * s, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = mix('#6b4a2b', '#352c38', night * 0.6);
  ctx.beginPath();
  ctx.arc(x, y, 2.4 * s, 0, TAU);
  ctx.fill();
  ctx.fillStyle = mix('#a77d50', '#4d4352', night * 0.6);
  ctx.beginPath();
  ctx.arc(x - 0.7 * s, y - 0.7 * s, 1 * s, 0, TAU);
  ctx.fill();
}


// --- campfire flames ---------------------------------------------------------------------

/** wind: -1..1 from a gust, bends the flames and the smoke. */
export function drawFlames(ctx, L, night, time, wind = 0) {
  const { fireX: x, ground: g, s } = L;
  const big = 0.65 + 0.35 * night;
  if (night > 0.2) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const r = 150 * s;
    const glow = ctx.createRadialGradient(x, g - 10 * s, 0, x, g - 10 * s, r);
    glow.addColorStop(0, `rgba(255,150,60,${0.34 * night * (0.92 + Math.sin(time * 11) * 0.08)})`);
    glow.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - r, g - 10 * s - r, r * 2, r * 2);
    ctx.restore();
  }
  const tongues = [
    [-7, 0.85, 0, '#e0562a'], [7, 0.8, 1.7, '#e0562a'], [0, 1.15, 3.1, '#f08a2c'], [-2, 0.7, 4.4, '#ffd166'],
  ];
  for (const [dx, hk, ph, col] of tongues) {
    const fh = (24 + Math.sin(time * 9 + ph) * 5 + Math.sin(time * 15.3 + ph) * 3) * hk * big * s;
    const sway = Math.sin(time * 5 + ph) * 3 * s + wind * 9 * s * hk;
    const bx = x + dx * s;
    const by = g - 4 * s;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(bx - 7 * s * hk, by);
    ctx.quadraticCurveTo(bx - 8 * s * hk, by - fh * 0.5, bx + sway, by - fh);
    ctx.quadraticCurveTo(bx + 8 * s * hk, by - fh * 0.5, bx + 7 * s * hk, by);
    ctx.closePath();
    ctx.fill();
  }
  if (night < 0.6) {
    // a thin curl of smoke by day
    for (let i = 0; i < 5; i++) {
      const t = (time * 0.35 + i / 5) % 1;
      ctx.fillStyle = `rgba(230,224,214,${0.35 * (1 - t) * (1 - night)})`;
      ctx.beginPath();
      ctx.arc(x + Math.sin(t * 6 + i) * 8 * s + t * 14 * s + wind * t * 110 * s, g - 30 * s - t * 90 * s * (1 - Math.abs(wind) * 0.5), (4 + t * 9) * s, 0, TAU);
      ctx.fill();
    }
  }
}


// --- live props ------------------------------------------------------------------------

/** Where the brush sits in his tool bucket (for grabbing it). */
export const brushHome = (L) => ({ x: L.bucketX + 5 * L.s, y: L.bucketY - 18 * L.s });

/** His tool bucket behind the pit; the brush sticks out of it when it's home. */
export function drawBucket(ctx, L, night, withBrush) {
  const { bucketX: x, bucketY: y, s } = L;
  ctx.lineCap = 'round';
  if (withBrush) {
    ctx.save();
    ctx.translate(x + 4 * s, y - 9 * s);
    ctx.rotate(0.25);
    ctx.strokeStyle = mix('#8a5a2b', '#3e3038', night * 0.5);
    ctx.lineWidth = 2.6 * s;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -12 * s);
    ctx.stroke();
    ctx.strokeStyle = mix('#d9c38f', '#5f5a62', night * 0.5);
    ctx.lineWidth = 5 * s;
    ctx.beginPath();
    ctx.moveTo(0, -12 * s);
    ctx.lineTo(0, -17 * s);
    ctx.stroke();
    ctx.restore();
  }
  // a trowel handle, always there
  ctx.strokeStyle = mix('#6b4f2e', '#33303a', night * 0.5);
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath();
  ctx.moveTo(x - 4 * s, y - 8 * s);
  ctx.lineTo(x - 7 * s, y - 17 * s);
  ctx.stroke();
  ctx.fillStyle = mix('#4f6b73', '#2c3340', night * 0.5);
  ctx.beginPath();
  ctx.moveTo(x - 9 * s, y - 12 * s);
  ctx.lineTo(x + 9 * s, y - 12 * s);
  ctx.lineTo(x + 7 * s, y + 2 * s);
  ctx.lineTo(x - 7 * s, y + 2 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(x - 9 * s, y - 12 * s, 18 * s, 2 * s);
}

/** (x, y) is where the handle meets the blade. */
const DIRT = '#9c6a3c'; // freshly dug soil

export function drawShovel(ctx, x, y, rot, s, night, stuck = false) {
  ctx.save();
  if (stuck) {
    // blade pushed into the dirt: hide what's under the surface, then a little heap round it
    ctx.beginPath();
    ctx.rect(x - 100 * s, y - 100 * s, 200 * s, 100 * s + 5 * s);
    ctx.clip();
  }
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.strokeStyle = mix('#7a5631', '#3a3038', night * 0.5);
  ctx.lineWidth = 3 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -52 * s);
  ctx.lineTo(0, 0);
  ctx.moveTo(-6 * s, -52 * s);
  ctx.lineTo(6 * s, -52 * s);
  ctx.stroke();
  ctx.fillStyle = mix('#8d8a86', '#45434d', night * 0.5);
  ctx.beginPath();
  ctx.moveTo(-7 * s, -2 * s);
  ctx.lineTo(7 * s, -2 * s);
  ctx.lineTo(5 * s, 12 * s);
  ctx.lineTo(0, 16 * s);
  ctx.lineTo(-5 * s, 12 * s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  if (stuck) {
    ctx.fillStyle = mix(DIRT, '#4b4560', night * 0.6);
    ctx.beginPath();
    ctx.ellipse(x + Math.sin(rot) * -5 * s, y + 5 * s, 9 * s, 3.5 * s, 0, Math.PI, TAU);
    ctx.fill();
  }
}
/** Where the shovel stands: by the main pit, or in the practice pit's dirt pile. */
export function shovelSpot(L, where) {
  // y = where the blade goes into the dirt (the top of the practice pit's pile)
  if (where === 'practice') return { x: L.prX + L.prRx + 24 * L.s, y: L.prY - 9 * L.s, rot: -0.2 };
  return { x: L.shovelX, y: L.ground - 3 * L.s, rot: 0.22 };
}
export const shovelGrip = (sp, s) => ({ x: sp.x + Math.sin(sp.rot) * 34 * s, y: sp.y - Math.cos(sp.rot) * 34 * s });

export const CRATE_W = 62;
export const CRATE_H = 40;

/**
 * The shipping crate, its bottom at (x, g). state: 'open' (straw, plus the ends of the
 * bones he's tossed in so far), 'closed' (lid nailed on, stenciled).
 */
export function drawCrate(ctx, x, g, s, night, state, bones = 0, shadow = true) {
  const w = CRATE_W * s;
  const h = CRATE_H * s;
  const sh = (c) => mix(c, '#3a3442', night * 0.6);
  if (shadow) {
    ctx.fillStyle = 'rgba(60,35,15,0.25)';
    ctx.beginPath();
    ctx.ellipse(x, g + 2 * s, w * 0.6, 6 * s, 0, 0, TAU);
    ctx.fill();
  }
  if (state !== 'closed') {
    // what's sticking up out of the straw goes behind the front boards
    const col = sh('#f0e6d0');
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineCap = 'round';
    for (let i = 0; i < Math.min(bones, 5); i++) {
      const bx = x + [-14, 12, -2, 20, -22][i] * s;
      const tilt = [-0.5, 0.6, -0.1, 0.9, -0.8][i];
      const len = [13, 10, 15, 9, 11][i] * s;
      const tx = bx + Math.sin(tilt) * len;
      const ty = g - h - Math.cos(tilt) * len;
      ctx.lineWidth = 3.4 * s;
      ctx.beginPath();
      ctx.moveTo(bx, g - h + 4 * s);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(tx - 1.6 * s, ty, 2.4 * s, 0, TAU);
      ctx.arc(tx + 1.6 * s, ty, 2.4 * s, 0, TAU);
      ctx.fill();
    }
  }
  ctx.fillStyle = sh('#a5794a');
  ctx.fillRect(x - w / 2, g - h, w, h);
  ctx.strokeStyle = sh('#7a5631');
  ctx.lineWidth = 3 * s;
  ctx.strokeRect(x - w / 2, g - h, w, h);
  ctx.beginPath();
  ctx.moveTo(x - w / 2, g - h / 2);
  ctx.lineTo(x + w / 2, g - h / 2);
  ctx.stroke();
  if (state !== 'closed') {
    ctx.strokeStyle = sh('#d9b860');
    ctx.lineWidth = 1.6 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const x0 = x - w / 2 + 4 * s + i * 6 * s;
      ctx.moveTo(x0, g - h + 2 * s);
      ctx.lineTo(x0 + Math.sin(i * 1.7) * 5 * s, g - h - 5 * s - (i % 3) * 2 * s);
    }
    ctx.stroke();
    return;
  }
  ctx.fillStyle = sh('#b8885a');
  ctx.fillRect(x - w / 2 - 3 * s, g - h - 6 * s, w + 6 * s, 7 * s);
  ctx.fillStyle = sh('#5a4030');
  for (const dx of [-w / 2 + 3 * s, 0, w / 2 - 3 * s]) {
    ctx.beginPath();
    ctx.arc(x + dx, g - h - 2.5 * s, 1.2 * s, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = sh('#a8432a');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(9 * s)}px "IBM Plex Mono", monospace`;
  ctx.fillText('FRAGILE', x, g - h * 0.74);
  ctx.fillStyle = sh('#3d2a17');
  ctx.fillText('MUSEUM', x, g - h * 0.24);
}

/** Where the crate rides on the truck: the bed's middle and its top. */
export const truckBed = (x, g, s) => ({ x: x - 22 * s, y: g - 31 * s });

/** The museum's flatbed, cab to the right, wheels on (x, g). Bounces a little when moving. */
export function drawTruck(ctx, x, g, s, night, time, moving, dir) {
  const sh = (c) => mix(c, '#3a3442', night * 0.6);
  const bob = moving ? Math.sin(time * 22) * 0.6 * s : 0;
  ctx.fillStyle = 'rgba(50,30,15,0.22)';
  ctx.beginPath();
  ctx.ellipse(x + 4 * s, g + 1 * s, 82 * s, 5 * s, 0, 0, TAU);
  ctx.fill();
  ctx.save();
  ctx.translate(0, bob);
  // chassis and bed
  ctx.fillStyle = sh('#3d3a36');
  ctx.fillRect(x - 66 * s, g - 22 * s, 146 * s, 7 * s);
  ctx.fillStyle = sh('#8c6a45');
  ctx.fillRect(x - 71 * s, g - 31 * s, 99 * s, 9 * s);
  ctx.strokeStyle = sh('#6b4f31');
  ctx.lineWidth = 1 * s;
  ctx.beginPath();
  for (let k = 1; k < 5; k++) {
    ctx.moveTo(x - 71 * s + k * 19.8 * s, g - 31 * s);
    ctx.lineTo(x - 71 * s + k * 19.8 * s, g - 22 * s);
  }
  ctx.stroke();
  // headboard behind the cab
  ctx.fillStyle = sh('#3d3a36');
  ctx.fillRect(x + 24 * s, g - 50 * s, 4 * s, 20 * s);
  // cab
  ctx.fillStyle = sh('#4f7f86');
  ctx.beginPath();
  ctx.moveTo(x + 29 * s, g - 18 * s);
  ctx.lineTo(x + 29 * s, g - 78 * s);
  ctx.quadraticCurveTo(x + 29 * s, g - 83 * s, x + 34 * s, g - 83 * s);
  ctx.lineTo(x + 60 * s, g - 83 * s);
  ctx.lineTo(x + 70 * s, g - 54 * s);
  ctx.lineTo(x + 82 * s, g - 50 * s);
  ctx.quadraticCurveTo(x + 86 * s, g - 49 * s, x + 86 * s, g - 44 * s);
  ctx.lineTo(x + 86 * s, g - 18 * s);
  ctx.closePath();
  ctx.fill();
  // window, with the driver in it
  ctx.fillStyle = night > 0.4 ? sh('#e8c983') : sh('#bfe0e6');
  ctx.beginPath();
  ctx.moveTo(x + 37 * s, g - 77 * s);
  ctx.lineTo(x + 57 * s, g - 77 * s);
  ctx.lineTo(x + 65 * s, g - 56 * s);
  ctx.lineTo(x + 37 * s, g - 56 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = sh('#6b4a33');
  ctx.beginPath();
  ctx.arc(x + 48 * s, g - 64 * s, 5 * s, 0, TAU);
  ctx.fill();
  ctx.fillRect(x + 43 * s, g - 60 * s, 10 * s, 4 * s);
  ctx.fillStyle = sh('#2f4a6b');
  ctx.fillRect(x + 42.5 * s, g - 71 * s, 11 * s, 4 * s);
  // door, mirror, bumper, lights
  ctx.strokeStyle = sh('#3c6168');
  ctx.lineWidth = 1.2 * s;
  ctx.strokeRect(x + 33 * s, g - 54 * s, 28 * s, 33 * s);
  ctx.fillStyle = sh('#3c6168');
  ctx.fillRect(x + 63 * s, g - 64 * s, 2 * s, 8 * s);
  ctx.fillStyle = sh('#9a9890');
  ctx.fillRect(x + 82 * s, g - 25 * s, 7 * s, 5 * s);
  ctx.fillStyle = night > 0.3 ? '#fff3c4' : sh('#f2e6b0');
  ctx.fillRect(x + 82 * s, g - 46 * s, 4 * s, 5 * s);
  ctx.fillStyle = sh('#c0503a');
  ctx.fillRect(x - 72 * s, g - 29 * s, 3 * s, 4 * s);
  ctx.fillStyle = sh('#e9dfc8');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(5 * s)}px "IBM Plex Mono", monospace`;
  ctx.fillText('MUSEUM', x + 47 * s, g - 40 * s);
  ctx.restore();
  // wheels (they don't bob)
  for (const wx of [x - 48 * s, x - 28 * s, x + 60 * s]) {
    ctx.fillStyle = sh('#262422');
    ctx.beginPath();
    ctx.arc(wx, g - 9 * s, 9 * s, 0, TAU);
    ctx.fill();
    ctx.fillStyle = sh('#8e8b84');
    ctx.beginPath();
    ctx.arc(wx, g - 9 * s, 3.8 * s, 0, TAU);
    ctx.fill();
    if (moving) {
      ctx.strokeStyle = sh('#4a4743');
      ctx.lineWidth = 1.2 * s;
      const r = time * 14 * dir;
      ctx.beginPath();
      ctx.moveTo(wx + Math.cos(r) * 3.8 * s, g - 9 * s + Math.sin(r) * 3.8 * s);
      ctx.lineTo(wx - Math.cos(r) * 3.8 * s, g - 9 * s - Math.sin(r) * 3.8 * s);
      ctx.stroke();
    }
  }
}

/** The practice pit as it's being dug (dug 0..1): a hole and its dirt pile. */
export function drawPracticePit(ctx, L, night, dug) {
  if (dug <= 0) return;
  const { prX: x, prY, prRx: rx, prRy: ry, s } = L;
  const y = prY + 4 * s;
  const k = clamp(dug, 0, 1);
  // the pile of dug-out dirt (fresh soil, darker than the sand), lit on top
  ctx.fillStyle = mix(DIRT, '#4b4560', night * 0.6);
  ctx.beginPath();
  ctx.ellipse(x + rx + 24 * s, y + 3 * s, (8 + 18 * k) * s, (6 + 14 * k) * s, 0, Math.PI, TAU);
  ctx.fill();
  ctx.fillStyle = mix('#b8844e', '#55506a', night * 0.6);
  ctx.beginPath();
  ctx.ellipse(x + rx + 20 * s, y + 3 * s - (4 + 9 * k) * s, (4 + 9 * k) * s, (2 + 4 * k) * s, -0.2, 0, TAU);
  ctx.fill();
  ctx.fillStyle = mix('#9b6a3c', '#4a4257', night * 0.6);
  ctx.beginPath();
  ctx.ellipse(x, y, (rx + 6 * s) * k, (ry + 3 * s) * k, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = mix('#6e4a28', '#352f40', night * 0.6);
  ctx.beginPath();
  ctx.ellipse(x, y, rx * k, ry * k, 0, 0, TAU);
  ctx.fill();
}

/** y = the ground under its feet; push 0..1 = mid push-up. */
export function drawLizard(ctx, x, y, s, face, t, push, night) {
  const col = mix('#7f8a4a', '#3c4250', night);
  const lift = (2 + push * 3) * s;
  ctx.save();
  ctx.translate(x, y - lift);
  ctx.scale(face, 1);
  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath();
  ctx.moveTo(-6 * s, 0);
  ctx.quadraticCurveTo(-14 * s, 1 * s + Math.sin(t * 3) * 1.5 * s, -22 * s, -2 * s + Math.sin(t * 3) * 2 * s);
  ctx.stroke();
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  for (const lx of [-5, 4]) {
    ctx.moveTo(lx * s, 0);
    ctx.lineTo(lx * s - 2 * s, lift);
    ctx.moveTo(lx * s, 0);
    ctx.lineTo(lx * s + 2 * s, lift);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 0, 8 * s, 2.8 * s, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(9 * s, -1 * s - push * 1 * s, 3.6 * s, 2.4 * s, -0.15, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#1e1a14';
  ctx.beginPath();
  ctx.arc(10 * s, -1.9 * s - push * 1 * s, 0.7 * s, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** A camel silhouette far away; y = its feet. */
export function drawCamel(ctx, x, y, s, face, phase, night) {
  const col = mix('#a07a52', '#272b42', night);
  ctx.save();
  ctx.globalAlpha = 0.85;
  ctx.translate(x, y);
  ctx.scale(face, 1);
  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.6 * s;
  ctx.beginPath();
  [-12, -8, 9, 13].forEach((lx, i) => {
    const sw = Math.sin(phase + (i % 2 ? Math.PI : 0) + (i < 2 ? 0 : Math.PI / 2)) * 0.3;
    ctx.moveTo(lx * s, -24 * s);
    ctx.lineTo(lx * s + Math.sin(sw) * 24 * s, 0);
  });
  ctx.moveTo(-16 * s, -30 * s);
  ctx.lineTo(-19 * s, -20 * s);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, -29 * s, 17 * s, 7 * s, 0, 0, TAU);
  ctx.ellipse(-2 * s, -35 * s, 8 * s, 6 * s, 0, 0, TAU);
  ctx.fill();
  ctx.lineWidth = 5 * s;
  ctx.beginPath();
  ctx.moveTo(13 * s, -30 * s);
  ctx.quadraticCurveTo(22 * s, -34 * s, 22 * s, -44 * s);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(25 * s, -44 * s, 5 * s, 2.6 * s, 0.1, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** y = where it touches the ground. */
export function drawTumbleweed(ctx, x, y, r, rot, night, seed) {
  ctx.save();
  ctx.translate(x, y - r);
  ctx.rotate(rot);
  ctx.strokeStyle = mix('#a8865a', '#4a4458', night);
  ctx.lineWidth = Math.max(1, r / 11);
  const rr = mulberry(seed);
  for (let i = 0; i < 18; i++) {
    const a0 = rr() * TAU;
    const rad = r * (0.5 + rr() * 0.5);
    ctx.beginPath();
    ctx.arc((rr() - 0.5) * r * 0.35, (rr() - 0.5) * r * 0.35, rad, a0, a0 + 1 + rr() * 2.2);
    ctx.stroke();
  }
  ctx.restore();
}
