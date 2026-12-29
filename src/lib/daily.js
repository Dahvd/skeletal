import puzzles from '../data/puzzles.json';
import decoys from '../data/decoys.json';

// Categories shown as tabs. Flip `enabled` on `prehistoric` once that data exists.
export const CATEGORIES = [
  { id: 'modern', label: 'Modern', enabled: true },
  { id: 'prehistoric', label: 'Prehistoric', enabled: false },
];

export const ALL_PUZZLES = puzzles;

/** YYYY-MM-DD in the player's local time zone. */
export function localDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Whole days between two YYYY-MM-DD keys (b - a), DST-safe. */
export function dayDiff(a, b) {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

/** Puzzles that can be scheduled as dailies. `pool: "practice"` rows are kept out so
 *  practice mode can never spoil a future daily. */
export function puzzlesFor(category) {
  return puzzles
    .filter((p) => p.category === category && (p.pool ?? 'daily') === 'daily')
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Today's puzzle for a category.
 * 1. A row whose `date` matches today wins.
 * 2. Otherwise rotate through the category's rows by day count, anchored on the
 *    earliest date, so every player still gets the same specimen.
 */
export function dailyPuzzle(category, dateKey) {
  const list = puzzlesFor(category);
  if (!list.length) return null;
  const exact = list.find((p) => p.date === dateKey);
  if (exact) return exact;
  const offset = dayDiff(list[0].date, dateKey);
  const idx = ((offset % list.length) + list.length) % list.length;
  return list[idx];
}

/**
 * While the game is in testing, practice can serve every specimen (the daily ones too),
 * so testers can play the whole library. Set this to false once the library is big
 * enough: practice then draws only from `pool: "practice"` rows and never spoils a daily.
 */
export const PRACTICE_INCLUDES_DAILY = true;

/** Specimens practice mode may serve. Today's daily is always left out. */
export function practicePool(category, dateKey) {
  const today = dailyPuzzle(category, dateKey);
  return puzzles.filter(
    (p) =>
      p.category === category &&
      p !== today &&
      (PRACTICE_INCLUDES_DAILY || p.pool === 'practice'),
  );
}

/** Every guessable species for a category: real puzzle rows plus decoys. */
export function guessPool(category) {
  const seen = new Set();
  const out = [];
  const all = puzzles.filter((p) => p.category === category); // both pools are guessable
  for (const row of [...all, ...decoys.filter((d) => d.category === category)]) {
    if (seen.has(row.common_name)) continue;
    seen.add(row.common_name);
    out.push({
      common_name: row.common_name,
      scientific_name: row.scientific_name,
      aliases: row.aliases || [],
    });
  }
  return out.sort((a, b) => a.common_name.localeCompare(b.common_name));
}

/** Parse "x,y,w,h" (normalized 0..1) into an object, or null. */
export function parseBox(str) {
  if (!str) return null;
  const parts = String(str).split(',').map((s) => parseFloat(s.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [x, y, w, h] = parts;
  return { x, y, w, h };
}

/** Per-specimen hide areas: [{box: "x,y,w,h", until: 3}] -> [{x, y, w, h, until}]. */
export function parseHides(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((h) => {
      const box = parseBox(h && h.box);
      const until = Math.round(Number(h && h.until));
      return box && until >= 2 && until <= 5 ? { ...box, until } : null;
    })
    .filter(Boolean);
}

/** Day number of a category's daily dig, counting its first scheduled day as No. 1. */
export function dailyNumber(category, dateKey) {
  const list = puzzlesFor(category);
  return list.length ? dayDiff(list[0].date, dateKey) + 1 : 1;
}

/** "DEC 23" style label for a YYYY-MM-DD key. */
export function shortDate(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
}
