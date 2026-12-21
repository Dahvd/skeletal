import { useEffect, useMemo, useRef } from 'react';
import { CANVAS_W, CANVAS_H } from '../lib/image.js';
import { FW, FH, LAYER_COUNT, ORDER_SPAN } from '../lib/reveal.js';
import { strataTexture, pitTexture } from '../lib/strata.js';

// Alpha ramp width in order units: a pixel fades from rock to clear as progress passes it.
const RAMP = 1 - ORDER_SPAN;

/**
 * Draws: pit floor -> specimen -> rock overlay with dug pockets cut out.
 * `progress` is the target layer (1..LAYER_COUNT). When it rises, the board animates
 * continuously from the old progress, clearing pixels in their precomputed dig order,
 * so new ground crumbles outward from existing pockets and new start points.
 */
export default function DigCanvas({ seed, specimen, fineOrder, progress, label }) {
  const ref = useRef(null);
  const shown = useRef({ order: null, p: progress });

  const pit = useMemo(() => pitTexture(seed), [seed]);
  const strata = useMemo(() => new Map(), [seed]);
  const getStrata = (i) => {
    if (!strata.has(i)) strata.set(i, strataTexture(seed, i));
    return strata.get(i);
  };

  // Scratch canvases, reused across frames.
  const scratch = useMemo(() => {
    const mask = document.createElement('canvas');
    mask.width = FW;
    mask.height = FH;
    const overlay = document.createElement('canvas');
    overlay.width = CANVAS_W;
    overlay.height = CANVAS_H;
    const mctx = mask.getContext('2d');
    return { mask, mctx, img: mctx.createImageData(FW, FH), overlay, octx: overlay.getContext('2d') };
  }, []);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !specimen || !fineOrder) return undefined;
    const ctx = canvas.getContext('2d');
    const { mask, mctx, img, overlay, octx } = scratch;
    const alpha = img.data;

    // A new specimen starts at its target without animating.
    if (shown.current.order !== fineOrder) shown.current = { order: fineOrder, p: progress };
    const from = Math.min(shown.current.p, progress);
    const to = progress;
    const rock = getStrata(Math.min(Math.ceil(to), LAYER_COUNT) - 1);

    const draw = (p) => {
      shown.current.p = p;
      for (let i = 0, n = fineOrder.length; i < n; i++) {
        const a = (p - fineOrder[i]) / RAMP;
        alpha[i * 4 + 3] = a <= 0 ? 0 : a >= 1 ? 255 : (a * 255) | 0;
      }
      mctx.putImageData(img, 0, 0);

      // Rock overlay with the dug mask cut out (mask upscaled with smoothing).
      octx.globalCompositeOperation = 'source-over';
      octx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      octx.drawImage(rock, 0, 0);
      octx.globalCompositeOperation = 'destination-out';
      octx.imageSmoothingEnabled = true;
      octx.drawImage(mask, 0, 0, CANVAS_W, CANVAS_H);

      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.drawImage(pit, 0, 0);
      ctx.drawImage(specimen, 0, 0);
      // Rock casts a soft shadow into each pocket, giving the trench walls depth.
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 3;
      ctx.drawImage(overlay, 0, 0);
      ctx.restore();
    };

    if (to - from < 1e-3) {
      draw(to);
      return undefined;
    }
    // Longer jumps (e.g. solving early) get a little more time, capped.
    const duration = Math.min(700 + 350 * (to - from), 1800);
    const start = performance.now();
    let raf;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      draw(from + (to - from) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specimen, fineOrder, progress, pit, scratch]);

  return (
    <canvas
      ref={ref}
      className="dig-canvas"
      width={CANVAS_W}
      height={CANVAS_H}
      role="img"
      aria-label={label || 'Excavation site'}
    />
  );
}
