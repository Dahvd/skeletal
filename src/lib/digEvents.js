// Tiny publish/subscribe so the dig-site scene can follow the game: the archaeologist's pit
// mirrors your board. The game publishes; nothing breaks if no one is listening.
let last = null;
const subs = new Set();

/** state: { key, specimen, fineOrder, layer, status, started, misses, answer (null while playing), number, practice } */
export function publishDig(state) {
  last = state;
  subs.forEach((f) => f(state, false));
}

/** Calls back with the latest state right away (initial = true), then on every change. */
export function subscribeDig(fn) {
  subs.add(fn);
  if (last) fn(last, true);
  return () => subs.delete(fn);
}

// You clicked into the guess box: you're about to guess, so he heads for the pit.
const focusSubs = new Set();
export const emitGuessFocus = () => focusSubs.forEach((f) => f());
export function onGuessFocus(fn) {
  focusSubs.add(fn);
  return () => focusSubs.delete(fn);
}

// The scene prototype's clipboard: flung into the dig site and brought back.
// Events: { type: 'flung', dir } | { type: 'return' }
const clipSubs = new Set();
export const emitClip = (e) => clipSubs.forEach((f) => f(e));
export function onClip(fn) {
  clipSubs.add(fn);
  return () => clipSubs.delete(fn);
}
