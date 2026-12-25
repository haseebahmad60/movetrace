import { moverOf } from './classify';
import { toCentipawns, winPercent, type Color } from './eval';
import type { PositionAnalysis } from './mistakes';

/**
 * Conversion: when you got a winning position, did you win the game? Chessigma and
 * Aimchess both report this ("advantage capitalization"), and it's a common weakness:
 * players who find good moves but then throw won games away.
 */
export const CONVERSION_WINNING = 80;

/** Did the player reach a winning position (win chance 80% or more, theirs) at any point? */
export function reachedWinning(
  positions: PositionAnalysis[],
  color: Color,
  first: Color = 'white',
): boolean {
  return positions.some((_, i) => isWinning(positions, i, color, first));
}

function isWinning(positions: PositionAnalysis[], i: number, color: Color, first: Color): boolean {
  const p = positions[i]!;
  if (p.eval.mate === 0) return moverOf(i, first) !== color; // the other side is mated
  const white = winPercent(toCentipawns(p.eval));
  return (color === 'white' ? white : 100 - white) >= CONVERSION_WINNING;
}

/**
 * Where a winning position got away (D-510): the player's last move that led from a winning
 * position to one that is not. When no move did, as in a game lost on time, it is the last
 * move from a winning position. Null when the player was never winning.
 */
export function slipPly(
  positions: PositionAnalysis[],
  color: Color,
  first: Color = 'white',
): number | null {
  const lastMove = positions.length - 2;
  let last: number | null = null;
  for (let i = positions.length - 1; i >= 0; i--) {
    if (!isWinning(positions, i, color, first)) continue;
    last ??= Math.max(0, Math.min(i, lastMove));
    if (i <= lastMove && moverOf(i, first) === color && !isWinning(positions, i + 1, color, first))
      return i;
  }
  return last;
}

export interface Conversion {
  /** Games where the player was winning at some point. */
  winning: number;
  /** Of those, how many they won. */
  won: number;
}
