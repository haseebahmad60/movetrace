/** Search depth per position. Chosen by the Phase B benchmark (docs/decisions.md D-013). */
export const DEFAULT_DEPTH = 14;

/**
 * How many engines to run at once. Each engine is a single-threaded worker,
 * so we use one per CPU core, keeping one core free for the page itself.
 */
export function defaultPoolSize(): number {
  const cores = navigator.hardwareConcurrency || 2;
  return Math.max(1, Math.min(6, cores - 1));
}
