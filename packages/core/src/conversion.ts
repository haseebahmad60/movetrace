import { moverOf, WINNING } from './classify';
import type { Color } from './eval';
import type { PositionAnalysis } from './mistakes';
import { winChanceAt } from './opening-explorer';

/**
 * Conversion: when you got a winning position, did you win the game? Chessigma and
 * Aimchess both report this ("advantage capitalization"), and it's a common weakness:
 * players who find good moves but then throw won games away.
 */
export const CONVERSION_WINNING = 80;

/** Did the player reach a winning position (win chance 80% or more, theirs) at any point? */
export function reachedWinning(
  positions: readonly PositionAnalysis[],
  color: Color,
  first: Color = 'white',
): boolean {
  return positions.some((p, i) => winChanceAt(p.eval, i, color, first) >= CONVERSION_WINNING);
}

/**
 * Is the win still there? The bar is lower than for getting a winning position, so a small
 * step over the line at 80 is not a win that got away (D-525).
 */
export const stillWinning = (win: number) => win >= WINNING;

/** "Win it back" (D-525): stay winning for this many moves. */
export const WIN_BACK_MOVES = 10;
/** It starts up to this many of the player's moves early, so nothing says which move matters. */
const LEAD_MOVES = 3;

/** Where a win got away. Plies count the moves of the game from 0. */
export interface SlippedWin {
  /** The player's move that let the win slip (D-510). */
  slip: number;
  /**
   * The player's turn to play on from: a winning position up to LEAD_MOVES moves earlier.
   * Null when the player was never winning with the move.
   */
  from: number | null;
}

/**
 * The last win that got away in a game: the player was winning, and one of their moves ended
 * that. When no move did, as in a game lost on time, it is the last move from a winning
 * position. Null when the player was never winning.
 */
export function slippedWin(
  positions: readonly PositionAnalysis[],
  color: Color,
  first: Color = 'white',
): SlippedWin | null {
  const win = positions.map((p, i) => winChanceAt(p.eval, i, color, first));
  const winning = (i: number) => win[i]! >= CONVERSION_WINNING;
  const lastWinning = win.findLastIndex((w) => w >= CONVERSION_WINNING);
  if (lastWinning < 0) return null;
  const lastMove = win.length - 2;
  const turns = win.flatMap((_, i) => (i <= lastMove && moverOf(i, first) === color ? [i] : []));

  const left = turns.findLast((i) => winning(i) && !winning(i + 1));
  let slip = Math.max(0, Math.min(lastWinning, lastMove));
  if (left !== undefined)
    // Often that was only a small step, and the move that cost the win came after it.
    slip = turns.find((i) => i >= left && !stillWinning(win[i + 1]!)) ?? left;

  let from = left ?? turns.findLast(winning) ?? null;
  for (let n = 0; n < LEAD_MOVES && from !== null; n++)
    if (from >= 2 && winning(from - 1) && winning(from - 2)) from -= 2;
  return { slip, from };
}

export interface Conversion {
  /** Games where the player was winning at some point. */
  winning: number;
  /** Of those, how many they won. */
  won: number;
}
