/**
 * How long the engines have really worked (D-610). A phone freezes a page whose screen is off,
 * and performance.now() runs on. Without this, one locked hour made every game look slow.
 *
 * A working engine writes several lines a second, also in a hidden tab, where timers are slow.
 * So a long silence in the middle of a search was a pause.
 */
const SILENCE_MS = 15_000;

let searches = 0;
let heardAt = 0;
let paused = 0;

/** Milliseconds, without the pauses. Only the difference between two calls means something. */
export const workTime = () => performance.now() - paused;

export function searchStarts() {
  if (!searches++) heardAt = performance.now();
}

export function searchEnds() {
  searches--;
}

/** Every line from an engine comes by here. */
export function engineSpoke() {
  if (!searches) return;
  const now = performance.now();
  if (now - heardAt > SILENCE_MS) paused += now - heardAt;
  heardAt = now;
}

/** How many engines of this page are searching a position right now. */
export const enginesSearching = () => searches;
