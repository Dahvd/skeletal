// Load a specimen cutout into a 1200x800 canvas, falling back to an SVG placeholder.

export const CANVAS_W = 1200;
export const CANVAS_H = 800;

function resolvePath(p) {
  if (/^(https?:|data:|blob:)/.test(p)) return p;
  return import.meta.env.BASE_URL + String(p).replace(/^\//, '');
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => (img.naturalWidth ? resolve(img) : reject(new Error('empty image')));
    img.onerror = () => reject(new Error(`failed to load ${src}`));
    img.src = src;
  });
}

/**
 * A generic, right-facing quadruped skeleton silhouette with a label, on a transparent
 * background, so the reveal system has real "bone" pixels to sample before cutouts exist.
 */
export function placeholderSvg() {
  // Label is deliberately generic: it is part of the "bone" pixels and must not leak the answer.
  const label = 'Placeholder specimen';
  const bone = '#ece3cf';
  const ribs = Array.from({ length: 9 }, (_, i) => {
    const x = 470 + i * 34;
    const h = 120 - Math.abs(i - 4) * 9;
    return `<path d="M${x} 330 q -14 ${h / 2} 4 ${h}" />`;
  }).join('');
  const verts = Array.from({ length: 22 }, (_, i) => {
    const x = 300 + i * 26;
    const y = 320 - Math.sin((i / 21) * Math.PI) * 30;
    return `<ellipse cx="${x}" cy="${y}" rx="11" ry="15" />`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
  <g fill="${bone}" stroke="#bfae8c" stroke-width="3">
    ${verts}
    <path d="M860 250 q 60 -40 130 -10 q 60 30 50 70 q -20 30 -90 30 q -60 0 -90 -30 z" />
    <circle cx="975" cy="285" r="14" fill="#3b2f25" />
    <path d="M200 330 q -60 20 -110 80" fill="none" stroke="${bone}" stroke-width="14" stroke-linecap="round" />
    <ellipse cx="350" cy="350" rx="70" ry="40" />
  </g>
  <g fill="none" stroke="${bone}" stroke-width="12" stroke-linecap="round">
    ${ribs}
    <path d="M360 370 l -20 130 l 25 110" /><path d="M330 370 l 20 130 l -30 110" />
    <path d="M760 340 l 10 140 l -5 130" /><path d="M790 340 l -10 140 l 20 130" />
  </g>
  <g font-family="Georgia, serif" text-anchor="middle" fill="#f4ead2">
    <text x="600" y="720" font-size="44" font-weight="bold">${label}</text>
    <text x="600" y="765" font-size="24" opacity="0.8">cutout image not found</text>
  </g>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Returns { canvas, isPlaceholder }. The canvas is CANVAS_W x CANVAS_H with the
 * image letterboxed ("contain") and centered.
 */
export async function loadSpecimen(puzzle) {
  let img;
  let isPlaceholder = false;
  try {
    img = await loadImage(resolvePath(puzzle.image_path));
  } catch {
    img = await loadImage(placeholderSvg());
    isPlaceholder = true;
  }
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const iw = img.naturalWidth || CANVAS_W;
  const ih = img.naturalHeight || CANVAS_H;
  const scale = Math.min(CANVAS_W / iw, CANVAS_H / ih);
  const w = iw * scale;
  const h = ih * scale;
  ctx.drawImage(img, (CANVAS_W - w) / 2, (CANVAS_H - h) / 2, w, h);
  return { canvas, isPlaceholder };
}
