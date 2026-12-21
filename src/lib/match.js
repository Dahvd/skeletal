// Guess matching. No browsable list: the player types a name and we resolve it.
//   exact     - a known name or alias (case, accents, punctuation, plurals ignored),
//               or a more specific name whose last word is a known animal
//               ("vampire bat" -> Bat, "king penguins" -> Penguin)
//   suggest   - close misspellings, offered as "Did you mean …?" (never auto-submitted)
//   unknown   - nothing close: the guess doesn't cost a layer

export function normalize(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Edit distance with adjacent transpositions ("fRgo" vs "fGRo" costs 1). */
export function editDistance(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev2 = null;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[n];
}

/** How many typos we'll still offer a suggestion for, by name length. */
function tolerance(len) {
  if (len <= 4) return 1;
  if (len <= 8) return 2;
  return 3;
}

/** Flatten a species pool into searchable terms. */
export function buildIndex(pool) {
  const terms = [];
  const byTerm = new Map();
  for (const sp of pool) {
    const labels = [sp.common_name, sp.scientific_name, ...(sp.aliases || [])].filter(Boolean);
    for (const label of labels) {
      const norm = normalize(label);
      if (!norm || byTerm.has(norm)) continue;
      byTerm.set(norm, sp.common_name);
      terms.push({ norm, answer: sp.common_name });
    }
  }
  return { terms, byTerm };
}

/** Exact lookup, forgiving simple plurals ("bats", "foxes", "geese" is a stretch). */
function lookup(q, byTerm) {
  if (byTerm.has(q)) return byTerm.get(q);
  for (const cand of [q.replace(/es$/, ''), q.replace(/s$/, ''), q.replace(/ies$/, 'y')]) {
    if (cand !== q && byTerm.has(cand)) return byTerm.get(cand);
  }
  return null;
}

/**
 * Resolve typed text.
 * Returns { answer } for a confident match, { suggestions: [names] } for likely typos,
 * or null when nothing is close.
 */
export function resolveGuess(text, { terms, byTerm }) {
  const q = normalize(text);
  if (!q) return null;

  const exact = lookup(q, byTerm);
  if (exact) return { answer: exact };

  // A more specific name for a known animal: "vampire bat", "emperor penguins".
  const words = q.split(' ');
  if (words.length > 1) {
    const head = lookup(words[words.length - 1], byTerm);
    if (head) return { answer: head };
  }

  // Close misspellings, best first, one entry per animal.
  const scored = new Map();
  for (const t of terms) {
    const d = editDistance(q, t.norm);
    if (d > tolerance(t.norm.length)) continue;
    const prev = scored.get(t.answer);
    if (prev === undefined || d < prev) scored.set(t.answer, d);
  }
  if (!scored.size) return null;
  const suggestions = [...scored.entries()]
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([answer]) => answer);
  return { suggestions };
}
