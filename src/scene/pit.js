// His pits mirror your board: the specimen, masked by the same dig order, uncovered to the
// same brush. One for today's dig and one for practice.

import { FW, FH, ORDER_SPAN, LAYER_COUNT } from '../lib/reveal.js';

const RAMP = 1 - ORDER_SPAN;
export const FULL = LAYER_COUNT + 2; // past every bone's dig order
export const PW = 300;
export const PH = 200;

export function makePit() {
  const mask = document.createElement('canvas');
  mask.width = FW;
  mask.height = FH;
  const mctx = mask.getContext('2d');
  const out = document.createElement('canvas');
  out.width = PW;
  out.height = PH;
  return { mask, mctx, img: mctx.createImageData(FW, FH), out, octx: out.getContext('2d'), data: null, shown: 0, cap: Infinity, drawn: -1 };
}

/** cap: while he packs it away, the dig plays backwards, latest-found bones first. */
export function renderPit(pit) {
  const p = Math.min(pit.shown, pit.cap);
  if (!pit.data || Math.abs(pit.drawn - p) < 0.005) return;
  pit.drawn = p;
  const { fineOrder, specimen } = pit.data;
  const al = pit.img.data;
  for (let i = 0, n = fineOrder.length; i < n; i++) {
    const v = (p - fineOrder[i]) / RAMP;
    al[i * 4 + 3] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0;
  }
  pit.mctx.putImageData(pit.img, 0, 0);
  const o = pit.octx;
  o.globalCompositeOperation = 'source-over';
  o.clearRect(0, 0, PW, PH);
  o.drawImage(specimen, 0, 0, PW, PH);
  o.globalCompositeOperation = 'destination-in';
  o.drawImage(pit.mask, 0, 0, PW, PH);
}

export const pitTarget = (st) => (st.status === 'playing' ? st.layer : FULL);
