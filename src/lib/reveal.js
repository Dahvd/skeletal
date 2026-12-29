// Bone-aware 5-layer reveal.
//
// The 1200x800 image is reduced to a grid of CELL x CELL cells, each recording how many
// of its pixels are "bone" (alpha > 0). Every cell then gets a single dig ORDER:
//   layer l (0-based) cells get order in [l, l + ORDER_SPAN], earlier = dug sooner.
// Showing layer L means clearing every cell with order <= L, so masks are nested by
// construction and the board can animate as a continuous outward crumble.
//
// Layers 1–4 open new patches and widen old ones ("breadth first, then connect": early
// layers mostly open new patches across the body, later layers mostly join them up),
// using a noisy Dijkstra flood over a "crack" cost field. Per-specimen HIDE areas (tusks,
// antlers, a beak: the giveaways) are hard-blocked until their brush: nothing inside one is
// cleared earlier, and the layer takes its bone budget from the rest of the body.
// The flood runs cheaply along bone and expensively across empty background,
// and only cells within a ragged margin of bone are cleared: pockets become trenches
// that hug the skeleton instead of holes in empty ground. Each layer grows until its
// share of bone pixels hits the target. Layer 5 brushes off the rest of the skeleton but
// keeps the same ragged margin: ground away from the bones stays buried (order NEVER).
//
// For rendering, the cell orders are resampled to a finer 2px grid (weighted median
// with a warped, jittered lookup) so pocket edges are smooth and crumbly, not blocky.

import { rngFrom } from './seed.js';
import { CANVAS_W, CANVAS_H } from './image.js';

export const CELL = 4;
export const GW = CANVAS_W / CELL; // 300
export const GH = CANVAS_H / CELL; // 200
export const FINE = 2;
export const FW = CANVAS_W / FINE; // 600
export const FH = CANVAS_H / FINE; // 400
export const LAYER_TARGETS = [0.135, 0.3, 0.5, 0.75, 1];
export const LAYER_COUNT = LAYER_TARGETS.length;
/** Each layer's orders fill [l, l + ORDER_SPAN]; the gap up to l + 1 keeps edges crisp. */
export const ORDER_SPAN = 0.9;
/** Ground far from any bone gets orders from NEVER up: still buried on the last brush. */
export const NEVER = LAYER_COUNT + 1;
/** Progress that clears the whole board, once the game is over. */
export const CLEAR_ALL = NEVER + 1;

const N = GW * GH;
const MIN_CENTER_DIST = 0.35 * CANVAS_W; // 420 px, Layer 1
const BACKGROUND_COST = 7; // floods follow bone; crossing empty ground is slow
const AVOID_COST = 5; // slow growth into the safety box on layers 1–2
const MARGIN_MIN = 2; // cells of rock cleared around bone (2–6 cells = 8–24 px)
const MARGIN_VAR = 4;
// Breadth first, then connect. Per layer: how many new patches to open, and what share
// of the layer's bone budget goes to them (the rest widens everything dug so far).
// Layer 1 picks 2–3 patches itself and is all new by definition.
const NEW_POCKETS = [null, 3, 2, 1];
const NEW_SHARE = [1, 0.7, 0.45, 0.2];

/** Count bone pixels (alpha > 0) per grid cell. */
export function boneGrid(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { data } = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
  const counts = new Uint16Array(N);
  let total = 0;
  for (let y = 0; y < CANVAS_H; y++) {
    const row = ((y / CELL) | 0) * GW;
    for (let x = 0; x < CANVAS_W; x++) {
      if (data[(y * CANVAS_W + x) * 4 + 3] > 0) {
        counts[row + ((x / CELL) | 0)]++;
        total++;
      }
    }
  }
  return { counts, total };
}

// --- noise -------------------------------------------------------------------

/** Smooth value noise in [0,1] over a w x h grid with a cellsX x cellsY lattice. */
function valueNoise(rng, w, h, cellsX, cellsY) {
  const lw = cellsX + 2;
  const lattice = new Float32Array(lw * (cellsY + 2));
  for (let i = 0; i < lattice.length; i++) lattice[i] = rng();
  const out = new Float32Array(w * h);
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < h; y++) {
    const fy = (y / h) * cellsY;
    const y0 = fy | 0;
    const ty = smooth(fy - y0);
    for (let x = 0; x < w; x++) {
      const fx = (x / w) * cellsX;
      const x0 = fx | 0;
      const tx = smooth(fx - x0);
      const i = y0 * lw + x0;
      const a = lattice[i] + (lattice[i + 1] - lattice[i]) * tx;
      const b = lattice[i + lw] + (lattice[i + lw + 1] - lattice[i + lw]) * tx;
      out[y * w + x] = a + (b - a) * ty;
    }
  }
  return out;
}

/** Cost field with low-cost "crack" ridges. */
function crackCost(seed) {
  const rng = rngFrom(seed, 'cracks');
  const n1 = valueNoise(rng, GW, GH, 9, 6);
  const n2 = valueNoise(rng, GW, GH, 22, 15);
  const n3 = valueNoise(rng, GW, GH, 50, 34);
  const cost = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const v = n1[i] * 0.55 + n2[i] * 0.3 + n3[i] * 0.15;
    const ridge = 1 - Math.abs(2 * v - 1); // 1 on the crack line
    cost[i] = 0.25 + 2.2 * (1 - ridge) ** 2 + rng() * 0.35;
  }
  return cost;
}

// --- grid helpers ----------------------------------------------------------------

class Heap {
  constructor() {
    this.k = [];
    this.v = [];
  }
  get size() {
    return this.k.length;
  }
  push(key, val) {
    const { k, v } = this;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop() {
    const { k, v } = this;
    const topK = k[0];
    const topV = v[0];
    const lastK = k.pop();
    const lastV = v.pop();
    if (k.length) {
      let i = 0;
      const n = k.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lastK) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lastK;
      v[i] = lastV;
    }
    return [topK, topV];
  }
}

/** Steps (8-connected) from each cell to the nearest source cell. */
function bfsDistance(isSource) {
  const d = new Float32Array(N).fill(Infinity);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < N; i++) {
    if (isSource(i)) {
      d[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % GW;
    const y = (i / GW) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const j = ny * GW + nx;
        if (d[j] === Infinity) {
          d[j] = d[i] + 1;
          queue[tail++] = j;
        }
      }
    }
  }
  return d;
}

const cellPx = (i) => ({ px: (i % GW) * CELL + CELL / 2, py: ((i / GW) | 0) * CELL + CELL / 2 });

function inBox(px, py, box) {
  if (!box) return false;
  const nx = px / CANVAS_W;
  const ny = py / CANVAS_H;
  return nx >= box.x && nx <= box.x + box.w && ny >= box.y && ny <= box.y + box.h;
}

// --- pocket centers -----------------------------------------------------------------

/**
 * Layer 1: up to `want` bone cells, >= minDist px apart, outside `avoid`. Spacing is
 * only relaxed when fewer than 2 fit (a compact skeleton); 2 well-spaced pockets beat 3.
 */
function pickSpread(rng, boneCells, want, minDist, avoid) {
  const chosen = [];
  let dist = minDist;
  for (let relax = 0; relax < 4; relax++) {
    const goal = relax === 0 ? want : 2;
    if (chosen.length >= goal) break;
    for (let tries = 0; tries < 400 && chosen.length < goal; tries++) {
      const cell = boneCells[(rng() * boneCells.length) | 0];
      const { px, py } = cellPx(cell);
      if (inBox(px, py, avoid)) continue;
      if (chosen.every((c) => Math.hypot(c.px - px, c.py - py) >= dist)) chosen.push({ cell, px, py });
    }
    dist *= 0.75;
  }
  if (!chosen.length) {
    // Bone entirely inside the avoid box: ignore the box rather than show nothing.
    const cell = boneCells[(rng() * boneCells.length) | 0];
    chosen.push({ cell, ...cellPx(cell) });
  }
  return chosen;
}

/** Later layers: bone cells far from anything already dug, so new info is spread out. */
function pickFar(rng, boneCells, revealed, want, avoid) {
  const dist = bfsDistance((i) => revealed[i] === 1);
  const cands = boneCells.filter((c) => !revealed[c] && !inBox(cellPx(c).px, cellPx(c).py, avoid));
  const chosen = [];
  for (let k = 0; k < want && cands.length; k++) {
    // Distance to revealed ground and to pockets already chosen this layer.
    const score = (c) => {
      const { px, py } = cellPx(c);
      const toChosen = chosen.reduce((m, o) => Math.min(m, Math.hypot(o.px - px, o.py - py) / CELL), Infinity);
      return Math.min(dist[c], toChosen);
    };
    let best = 0;
    for (const c of cands) best = Math.max(best, score(c));
    if (best < 3) break; // nothing meaningfully far away is left
    const pool = cands.filter((c) => score(c) >= best * 0.6);
    const cell = pool[(rng() * pool.length) | 0];
    chosen.push({ cell, ...cellPx(cell) });
  }
  return chosen;
}

// --- main ----------------------------------------------------------------------

/**
 * `avoidBox` (soft): no pockets start in it on layers 1–2, and floods cross it slowly.
 * `hides` (hard): [{x, y, w, h, until}] shares of the canvas; cells inside stay buried
 * until brush `until` (2–5).
 * Returns {
 *   order:      Float32Array (GW*GH) dig order per cell, in [0, LAYER_COUNT - 1 + ORDER_SPAN]
 *   fineOrder:  Float32Array (FW*FH) the same, resampled with smooth, crumbly edges
 *   coverage:   share of bone pixels exposed at each layer
 *   centers:    pocket start points with their layer
 * }
 */
export function buildLayers({ counts, total }, seed, avoidBox, hides = []) {
  const rng = rngFrom(seed, 'centers');
  const order = new Float32Array(N).fill(LAYER_COUNT - 1);
  const coverage = [];
  const centers = [];
  const boneCells = [];
  for (let i = 0; i < N; i++) if (counts[i] > 0) boneCells.push(i);
  // Pockets start only on solid bone (>= half-full cells), never on faint specks or fringes.
  const solid = boneCells.filter((i) => counts[i] >= (CELL * CELL) / 2);
  const startCells = solid.length ? solid : boneCells;

  if (!boneCells.length || !total) {
    for (let l = 0; l < LAYER_COUNT; l++) coverage.push(l === LAYER_COUNT - 1 ? 1 : 0);
    return { order, fineOrder: resample(order, seed), coverage, centers };
  }

  const crack = crackCost(seed);
  const avoidCells = new Uint8Array(N);
  if (avoidBox) {
    for (let i = 0; i < N; i++) {
      const { px, py } = cellPx(i);
      if (inBox(px, py, avoidBox)) avoidCells[i] = 1;
    }
  }
  // Hard-hidden areas: hideUntil[i] = first brush (1-based) that may clear cell i.
  const hideUntil = new Uint8Array(N);
  for (const h of hides || []) {
    for (let i = 0; i < N; i++) {
      const { px, py } = cellPx(i);
      if (inBox(px, py, h)) hideUntil[i] = Math.max(hideUntil[i], h.until);
    }
  }
  let layerNow = 0; // 0-based layer being built
  const blocked = (i) => hideUntil[i] > layerNow + 1;

  // Ragged margin of rock cleared around bone.
  const toBone = bfsDistance((i) => counts[i] > 0);
  const marginNoise = valueNoise(rngFrom(seed, 'margin'), GW, GH, 40, 27);
  const diggable = new Uint8Array(N);
  for (let i = 0; i < N; i++) diggable[i] = toBone[i] <= MARGIN_MIN + MARGIN_VAR * marginNoise[i] ? 1 : 0;

  const revealed = new Uint8Array(N);
  let bone = 0;

  /**
   * Dijkstra from `seeds` (plus every revealed cell when `grow`), clearing diggable cells
   * until `target` bone is exposed. Returns [cell, dist, cell, dist, ...] in dig order.
   */
  const flood = (seeds, grow, useAvoid, target) => {
    const dist = new Float64Array(N).fill(Infinity);
    const done = new Uint8Array(N);
    const heap = new Heap();
    if (grow) {
      for (let i = 0; i < N; i++) {
        if (revealed[i]) {
          dist[i] = 0;
          heap.push(0, i);
        }
      }
    }
    for (const s of seeds) {
      dist[s] = 0;
      heap.push(0, s);
    }
    const dug = [];
    while (heap.size && bone < target) {
      const [d, i] = heap.pop();
      if (done[i] || d > dist[i]) continue;
      done[i] = 1;
      if (!revealed[i] && diggable[i] && !blocked(i)) {
        revealed[i] = 1;
        bone += counts[i];
        dug.push(i, d);
      }
      const x = i % GW;
      const y = (i / GW) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0);
        const ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const j = ny * GW + nx;
        if (done[j] || blocked(j)) continue;
        let step = crack[j];
        if (!counts[j] && target !== Infinity) step *= BACKGROUND_COST;
        if (useAvoid && avoidCells[j]) step *= AVOID_COST;
        const nd = d + step;
        if (nd < dist[j]) {
          dist[j] = nd;
          heap.push(nd, j);
        }
      }
    }
    return dug;
  };

  /** Spread a flood's cells over [layer, layer + ORDER_SPAN] by distance, for the animation. */
  const assignOrder = (layer, dug) => {
    let maxD = 0;
    for (let k = 1; k < dug.length; k += 2) maxD = Math.max(maxD, dug[k]);
    for (let k = 0; k < dug.length; k += 2) {
      order[dug[k]] = layer + ORDER_SPAN * (maxD > 0 ? dug[k + 1] / maxD : 0);
    }
  };

  for (let l = 0; l < LAYER_COUNT - 1; l++) {
    layerNow = l;
    const useAvoid = l <= 1 ? avoidBox : null;
    const open = startCells.filter((c) => !blocked(c));
    const starts = open.length ? open : startCells;
    const picked =
      l === 0
        ? pickSpread(rng, starts, 2 + (rng() < 0.5 ? 1 : 0), MIN_CENTER_DIST, useAvoid)
        : pickFar(rng, starts, revealed, NEW_POCKETS[l], useAvoid);
    centers.push(...picked.map((c) => ({ ...c, layer: l + 1 })));
    const start = bone;
    // Hidden bone can't count toward this layer: cap the target below what's reachable.
    let hiddenBone = 0;
    for (const i of boneCells) if (blocked(i)) hiddenBone += counts[i];
    const target = Math.max(start, Math.min(LAYER_TARGETS[l] * total, 0.92 * (total - hiddenBone)));
    // Phase 1: new patches only, up to their share of this layer's budget.
    const fresh = picked.length
      ? flood(picked.map((c) => c.cell), false, useAvoid, start + NEW_SHARE[l] * (target - start))
      : [];
    // Phase 2: widen everything dug so far (including the new patches) to the target.
    const widen = flood([], true, useAvoid, target);
    // Both phases animate at the same time, each over the full span of the layer.
    assignOrder(l, fresh);
    assignOrder(l, widen);
    coverage.push(bone / total);
  }
  layerNow = LAYER_COUNT - 1;
  // Final layer: the rest of the skeleton (every bone cell is diggable), crumbling outward
  // from the pockets. Ground beyond the margin stays buried.
  assignOrder(LAYER_COUNT - 1, flood([], true, null, Infinity));
  // After the result it crumbles away outward from the trenches.
  let far = 1;
  for (let i = 0; i < N; i++) if (!revealed[i]) far = Math.max(far, toBone[i]);
  for (let i = 0; i < N; i++) if (!revealed[i]) order[i] = NEVER + ORDER_SPAN * (toBone[i] / far);
  coverage.push(1);

  return { order, fineOrder: resample(order, seed), coverage, centers };
}

/** Cells revealed at a given 1-based layer (for tests and debugging). */
export function maskAt(order, layer) {
  const m = new Uint8Array(order.length);
  for (let i = 0; i < order.length; i++) m[i] = order[i] <= layer - 1 + ORDER_SPAN ? 1 : 0;
  return m;
}

/**
 * Resample cell orders onto the FW x FH render grid. Each fine pixel takes the
 * bilinear-weighted MEDIAN of its 4 nearest cells: that is the threshold-0.5 contour
 * of every layer's mask at once, so edges come out smooth and layers stay nested.
 * The lookup position is warped by smooth noise plus per-pixel jitter for crumbly edges.
 */
function resample(order, seed) {
  const rng = rngFrom(seed, 'edges');
  const wx = valueNoise(rng, FW, FH, 70, 47);
  const wy = valueNoise(rng, FW, FH, 70, 47);
  const out = new Float32Array(FW * FH);
  const scale = FINE / CELL;
  const v = [0, 0, 0, 0];
  const w = [0, 0, 0, 0];
  for (let fy = 0; fy < FH; fy++) {
    for (let fx = 0; fx < FW; fx++) {
      const fi = fy * FW + fx;
      let cx = (fx + 0.5) * scale - 0.5 + (wx[fi] - 0.5) * 1.4 + (rng() - 0.5) * 0.6;
      let cy = (fy + 0.5) * scale - 0.5 + (wy[fi] - 0.5) * 1.4 + (rng() - 0.5) * 0.6;
      cx = Math.min(Math.max(cx, 0), GW - 1);
      cy = Math.min(Math.max(cy, 0), GH - 1);
      const x0 = Math.floor(cx);
      const y0 = Math.floor(cy);
      const x1 = Math.min(x0 + 1, GW - 1);
      const y1 = Math.min(y0 + 1, GH - 1);
      const tx = cx - x0;
      const ty = cy - y0;
      v[0] = order[y0 * GW + x0]; w[0] = (1 - tx) * (1 - ty);
      v[1] = order[y0 * GW + x1]; w[1] = tx * (1 - ty);
      v[2] = order[y1 * GW + x0]; w[2] = (1 - tx) * ty;
      v[3] = order[y1 * GW + x1]; w[3] = tx * ty;
      // Weighted median of 4 values: insertion sort, then walk to half the weight.
      for (let a = 1; a < 4; a++) {
        const va = v[a];
        const wa = w[a];
        let b = a - 1;
        while (b >= 0 && v[b] > va) {
          v[b + 1] = v[b];
          w[b + 1] = w[b];
          b--;
        }
        v[b + 1] = va;
        w[b + 1] = wa;
      }
      let acc = 0;
      let m = v[3];
      for (let a = 0; a < 4; a++) {
        acc += w[a];
        if (acc >= 0.5) {
          m = v[a];
          break;
        }
      }
      out[fi] = m;
    }
  }
  return out;
}
