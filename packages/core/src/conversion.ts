import { toCentipawns, winPercent, type Color } from './eval';
import type { GameResult } from './game';
import type { PositionAnalysis } from './mistakes';

/**
 * Conversion: when you got a winning position, did you win the game? Chessigma and
 * Aimchess both report this ("advantage capitalization"), and it's a common weakness:
 * players who find good moves but then throw won games away.
 */
export const CONVERSION_WINNING = 80;

/** Did the player reach a winning position (win chance 80% or more, theirs) at any point? */
export function reachedWinning(positions: PositionAnalysis[], color: Color): boolean {
  return positions.some((p, i) => {
    if (p.eval.mate === 0) return (i % 2 === 0) !== (color === 'white'); // the other side is mated
    const white = winPercent(toCentipawns(p.eval));
    return (color === 'white' ? white : 100 - white) >= CONVERSION_WINNING;
  });
}

export interface Conversion {
  /** Games where the player was winning at some point. */
  winning: number;
  /** Of those, how many they won. */
  won: number;
}

export function conversion(
  games: { positions: PositionAnalysis[]; color: Color; result: GameResult }[],
): Conversion {
  const winning = games.filter((g) => reachedWinning(g.positions, g.color));
  return { winning: winning.length, won: winning.filter((g) => g.result === 'win').length };
}
