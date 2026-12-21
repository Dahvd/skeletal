# Skeletal: Daily Specimen Dig

A daily skeleton-guessing game. React + Vite, static hosting, no backend.

```bash
npm install
npm run dev       # local dev
npm run build     # static site in dist/ (works from any sub-path; base is './')
```

## Adding specimen images
Drop transparent, right-facing PNG cutouts (ideally 1200x800) at the paths in
`src/data/puzzles.json` → `image_path`, e.g. `public/images/bat.png`.
Until a file exists, a generic SVG placeholder skeleton is used. Then replace each
`PASTE_*_FILE_PAGE_URL` with the Wikimedia Commons file page URL; the Credits modal
links it automatically.

## How the daily puzzle is chosen
Seed = `<local YYYY-MM-DD>-<category>` (e.g. `2026-12-21-modern`).
1. A row whose `date` equals today is used.
2. Otherwise the category's rows rotate by day count from the earliest `date`.

## Data files
- `src/data/puzzles.json`: puzzle rows (schema as in the brief).
- `src/data/decoys.json`: ~240 other animals the guess box recognises, so a wrong-but-real
  guess costs a layer and "don't know that one" doesn't reveal how small the answer list is.
  Same `common_name`/`scientific_name`/`aliases` shape.

## Guessing (`src/lib/match.js`)
No dropdown list. A typed name resolves as:
- **exact**: any name/alias/scientific name (case, accents, punctuation, plurals ignored), or a
  more specific name ending in a known animal ("vampire bat" → Bat, "king penguin" → Penguin);
- **Did you mean…?**: up to 3 close misspellings, confirmed with a tap or Enter;
- **unknown**: "Hmm, don't know …", which does not cost a layer.

## Credits
The About screen names only specimens already played; today's appears once it's finished,
and future ones are just counted. The solved screen always shows the image credit.

## Enabling the prehistoric tab
Add rows with `"category": "prehistoric"` (and decoys if wanted), then set
`enabled: true` for it in `CATEGORIES` in `src/lib/daily.js`. Tabs appear once 2+
categories are enabled. Streaks and saves are already tracked per category.

## Reveal system (`src/lib/reveal.js`)
Image → 300x200 grid of 4px cells, counting alpha>0 pixels per cell. Every cell gets one
**dig order**; showing layer L clears every cell whose order falls in layers 1..L, so layers
are nested and the board animates as a continuous crumble between them.

- Layer 1 starts 2–3 pockets on solid bone, ≥35% of canvas width apart, outside
  `avoid_box_layer_1`. Layers 2–4 add pockets on bone far from anything dug so far
  (Layer 2 still respects the avoid box).
- A noisy Dijkstra flood over a ridged "crack" cost field grows each layer until bone
  coverage hits 13.5% / 30% / 50% / 75%. It runs cheaply along bone, expensively across
  empty ground, and slowly inside the avoid box on layers 1–2.
- Only rock within a ragged 8–24px margin of bone is cleared on layers 1–4, so pockets
  are trenches that follow the skeleton rather than holes in empty ground. Layer 5
  sweeps away the rest.
- Orders are resampled to a 2px grid (warped weighted median) for smooth, crumbly edges.

Tuning: run `npm run dev` and open `/debug.html` to see every specimen at all 5 layers.
