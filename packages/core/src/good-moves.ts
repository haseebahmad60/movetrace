import type { Color, Eval } from './eval';
import type { Mistake } from './mistakes';
import { winFor } from './puzzles';
import { INACCURACY_DROP } from './review';

/*
 * Does a mistake make a clear puzzle? (D-550). A puzzle teaches something when few moves are
 * right. Where any calm move will do, the mistake is real, but there is nothing to find.
 */

/** How many of the best moves the engine compares. */
export const GOOD_MOVES_SEARCHED = 4;
/** With more good moves than this, a mistake is no puzzle. */
const MAX_GOOD_MOVES = 3;

/**
 * How many moves are good enough to be the answer, by the rule that judges answers
 * (goodAnswer): they lose less than INACCURACY_DROP against the best one. `evals` are the
 * scores after the engine's best moves, White's view, best first.
 */
export function countGoodMoves(mover: Color, evals: readonly Eval[]): number {
  const wins = evals.map((e) => winFor(e, mover));
  return wins.filter((w) => wins[0]! - w < INACCURACY_DROP).length;
}

/** False when too many moves are right. A mistake that wasn't checked yet counts as clear. */
export function isClearPuzzle(m: Pick<Mistake, 'goodMoves'>): boolean {
  return (m.goodMoves ?? 1) <= MAX_GOOD_MOVES;
}
