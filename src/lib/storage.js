import { dayDiff } from './daily.js';

const KEY = 'skeletal:v1';

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

function save(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* storage full or disabled: play continues without persistence */
  }
}

function cat(data, category) {
  data[category] ||= { games: {}, streak: 0, maxStreak: 0, lastSolved: null, played: 0, wins: 0 };
  return data[category];
}

/** Saved game for a date, or a fresh one. history items: 'dig' | 'miss' | 'win' */
export function loadGame(category, dateKey) {
  const c = cat(load(), category);
  return c.games[dateKey] || { layer: 1, history: [], guesses: [], status: 'playing', hintUsed: false };
}

export const freshGame = () => ({ layer: 1, history: [], guesses: [], status: 'playing', hintUsed: false });

/** Dev only: forget one day's game so it can be replayed (stats are left alone). */
export function resetGame(category, dateKey) {
  const data = load();
  delete cat(data, category).games[dateKey];
  save(data);
}

export function saveGame(category, dateKey, game) {
  const data = load();
  const c = cat(data, category);
  const before = c.games[dateKey]?.status;
  c.games[dateKey] = game;

  // Update stats once, on the transition into a finished state.
  if (before !== game.status && game.status !== 'playing') {
    c.played += 1;
    if (game.status === 'won') {
      c.wins += 1;
      c.streak = c.lastSolved && dayDiff(c.lastSolved, dateKey) === 1 ? c.streak + 1 : 1;
      c.lastSolved = dateKey;
      c.maxStreak = Math.max(c.maxStreak, c.streak);
    } else {
      c.streak = 0;
    }
  }
  save(data);
}

/** Current streak, treated as broken if the last solve is older than yesterday. */
export function loadStats(category, dateKey) {
  const c = cat(load(), category);
  const alive = c.lastSolved && dayDiff(c.lastSolved, dateKey) <= 1;
  return {
    streak: alive ? c.streak : 0,
    maxStreak: c.maxStreak,
    played: c.played,
    wins: c.wins,
  };
}
