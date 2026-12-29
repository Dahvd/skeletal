# Skeletal: Daily Specimen Dig

A daily skeleton-guessing game. React + Vite, static hosting, no backend.

```bash
npm install
npm run dev       # local dev
npm run build     # static site in dist/ (works from any sub-path; base is './')
```

## Adding specimen images
Images come from Wikimedia Commons through a three-step pipeline (Python; install with
`python3 -m venv .venv && .venv/bin/pip install -r scripts/requirements.txt`):

1. **Find**: `python scripts/find_candidates.py --list scripts/lists/test20.txt` (or
   `--animals "Horse,Cat"`). Downloads up to 10 photos per animal into
   `raw_images/candidates/<slug>/`, keeping only safe licenses (CC0, public domain,
   CC BY, CC BY-SA) and skipping drawings, fossils, X-rays and skull-only shots where
   it can. The photo already in the game is always included.
2. **Pick**: `python scripts/review_server.py`, then open http://localhost:8765. Click a
   photo per animal (or Skip) and Save. `?filter=todo` shows only unpicked animals.
3. **Cut out**: `python scripts/apply_picks.py --preview` makes cutouts in
   `raw_images/review/preview/` with a contact sheet (`sheet.png`) and leaves the game
   untouched. Without `--preview` it writes `public/images/<slug>.webp` and records
   source, creator, license and changes in `specimens.manifest.json`.

Per-animal cleanup settings live in `raw_images/review/picks.json` under `spec`:
`crop`, `method`/`model` (threshold or rembg), `cut_below` (cut off a stand),
`erase` and `rods` boxes, `rod_lines` (slanted mounting rods), `bone_only`,
`brighten`. Boxes are shares of the specimen's bounding box.

Then add or update the row in `src/data/puzzles.json` (credit fields come from the
manifest; `fact_source` must be a page that states the fun fact). Missing images fall
back to a generic SVG placeholder.

## How the daily puzzle is chosen
Seed = `<local YYYY-MM-DD>-<category>` (e.g. `2026-12-21-modern`).
1. A row whose `date` equals today is used.
2. Otherwise the category's rows rotate by day count from the earliest `date`.

**Practice mode** (the Daily | Practice switch) serves random specimens, never today's
daily, cycling through all of them before repeating. It never touches streaks or stats
and saves its own progress under `skeletal:practice:v1`. While testing,
`PRACTICE_INCLUDES_DAILY` in `src/lib/daily.js` is `true`, so practice can serve every
specimen. Set it to `false` once there are enough `pool: "practice"` rows, so practice
can't spoil upcoming dailies.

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

## Brushes

Players see each reveal step as a **brush**: one more pass of sweeping dirt off the whole
specimen. The code still calls a step a "layer" (`game.layer`, `LAYER_COUNT`), so saved games
from before the redesign keep working. The dirt is one flat soil texture seen from above
(`src/lib/strata.js`), so nothing suggests the bones sit at different depths. Even on the
last brush only the bones and a ragged margin around them are cleared: the rest of the board
stays buried, so a fully uncovered skeleton still looks like a dig in progress. Once the game is over the
rest of the dirt crumbles away.

Share squares: 🟫 a brush, ❌ a wrong guess, 🦴 where you found it, ⬜ brushes you didn't need.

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
- **Hide areas** (`hide` in each puzzle row) keep the giveaway parts buried: tusks, antlers,
  beaks, wing fingers, necks. Each is `{ "box": "x,y,w,h", "until": N }` in shares of the
  1200x800 canvas; nothing inside is cleared before brush N (2–5), and earlier brushes take
  their share of bone from the rest of the body. Unlike the soft avoid box, this is a hard
  block. Check them on `/debug.html` (outlines show each box and its brush; `?only=Deer,Elephant`
  narrows the list, `?boxes=0` hides the outlines).
- Only rock within a ragged 8–24px margin of bone is cleared on layers 1–4, so pockets
  are trenches that follow the skeleton rather than holes in empty ground. Layer 5
  brushes off the rest of the bones; ground beyond the margin stays buried (orders from `NEVER`)
  until the game ends, when the board animates to `CLEAR_ALL`.
- Orders are resampled to a 2px grid (warped weighted median) for smooth, crumbly edges.

Tuning: run `npm run dev` and open `/debug.html` to see every specimen at all 5 layers.
