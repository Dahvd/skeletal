import { practicePool } from './daily.js';

// Practice progress lives apart from the daily games and never touches streaks or stats.
const KEY = 'skeletal:practice:v1';

const freshGame = () => ({ layer: 1, history: [], guesses: [], status: 'playing', hintUsed: false });

function loadAll() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

function saveAll(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* storage full or disabled: practice still works for this visit */
  }
}

/**
 * Pick the next specimen: one not yet seen this cycle, at random. When every specimen has
 * been seen, a new cycle starts (each cycle digs a fresh pattern) and the one just played
 * is skipped so it doesn't repeat straight away.
 */
function pick(pool, state) {
  let { seen = [], cycle = 0 } = state;
  let options = pool.filter((p) => !seen.includes(p.common_name));
  if (!options.length) {
    seen = [];
    cycle += 1;
    options = pool.filter((p) => p.common_name !== state.name);
    if (!options.length) options = pool;
  }
  const next = options[Math.floor(Math.random() * options.length)];
  return { name: next.common_name, cycle, seen: [...seen, next.common_name], game: freshGame() };
}

/** Current practice round for a category, resuming one in progress after a refresh. */
export function loadPractice(category, dateKey) {
  const pool = practicePool(category, dateKey);
  if (!pool.length) return null;
  const all = loadAll();
  let state = all[category] || {};
  if (!pool.some((p) => p.common_name === state.name)) {
    // Nothing started, or the saved specimen is today's daily now: start another.
    state = pick(pool, state);
    saveAll({ ...all, [category]: state });
  }
  return { ...state, total: pool.length };
}

export function savePractice(category, state) {
  const { total, ...rest } = state;
  saveAll({ ...loadAll(), [category]: rest });
}

export function nextPractice(category, dateKey, state) {
  const pool = practicePool(category, dateKey);
  const next = pick(pool, state);
  savePractice(category, next);
  return { ...next, total: pool.length };
}
