/**
 * An engine evaluation of a position, always from White's point of view.
 *
 * Exactly one of `cp` or `mate` is set:
 * - cp: centipawns. +150 means White is 1.5 pawns better.
 * - mate: moves to mate. +3 means White mates in 3, -2 means Black mates in 2.
 *   0 means the side to move is already checkmated.
 */
export type Eval = { cp: number; mate?: undefined } | { mate: number; cp?: undefined };

export type Color = 'white' | 'black';

/** Big enough to beat any real centipawn score, small enough to stay readable. */
const MATE_CP = 10_000;

/**
 * Turns an eval into one number (centipawns, White's view) so evals can be compared.
 * A mate is worth more than any material, and a faster mate is worth more than a slow one.
 */
export function toCentipawns(e: Eval): number {
  if (e.mate === undefined) return e.cp;
  if (e.mate > 0) return MATE_CP - e.mate;
  if (e.mate < 0) return -MATE_CP - e.mate;
  // mate 0: the side to move is mated. We don't know who that is from the eval alone,
  // so callers must not pass mate 0 here. See evalForMover in classify.ts.
  throw new Error('mate 0 needs the side to move; use the position to decide');
}

/** Flips a White's-view score to the given side's view. */
export function forColor(cp: number, color: Color): number {
  return color === 'white' ? cp : -cp;
}

/**
 * Chance of winning (0 to 100) for the side whose view `cp` is in.
 *
 * This is the logistic curve Lichess fitted to millions of real games.
 * It squashes large advantages together: +700 and +1200 are both close to 100%,
 * while +0 and +200 are far apart. That is exactly why we score mistakes with it:
 * losing two pawns at +9 barely matters, losing two pawns at +0.5 decides the game.
 */
export function winPercent(cp: number): number {
  const clamped = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}
