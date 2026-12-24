/** Search depth per position. Chosen by the Phase B benchmark (docs/decisions.md D-013). */
export const DEFAULT_DEPTH = 14;

/** How one kind of scan searches a position. */
export interface ScanSettings {
  depth: number;
  /** Stops a position that explodes, so one move can't hold up the whole game. */
  nodes?: number;
  /** A hang guard, not a time limit. */
  moveTimeoutMs?: number;
}

/**
 * The deep scan of one game (D-370). Depth 18 found 92 of 100 real mistakes where depth 14
 * found 81. Depth 20 took twice as long and found no more (`check-accuracy.ts depths`).
 * One position in 100 reaches the node limit.
 * Two minutes a position is far more than the node limit takes, also on a slow phone.
 */
export const DEEP_SCAN: ScanSettings = {
  depth: 18,
  nodes: 3_000_000,
  moveTimeoutMs: 120_000,
};

/**
 * How many engines to run at once. Each engine is a single-threaded worker,
 * so we use one per CPU core, keeping one core free for the page itself.
 */
export function defaultPoolSize(): number {
  const cores = navigator.hardwareConcurrency || 2;
  return Math.max(1, Math.min(6, cores - 1));
}
