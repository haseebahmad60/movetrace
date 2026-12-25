import type { Eval } from './eval';
import { toCentipawns, winPercent } from './eval';
import { lineSteps } from './explain';

/*
 * Helpers for the live engine view (decision D-050): the eval bar next to the board and
 * the engine's best line written out in chess notation, like on Lichess or Chess.com.
 */

/** Who is to move in a FEN. */
function sideToMove(fen: string): 'white' | 'black' {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

/**
 * How much of the eval bar is White's, from 0 to 100. Uses the same win-chance curve as
 * mistake scoring, so +0.5 and +1.5 look clearly different but +8 and +15 look the same.
 * A forced mate fills the bar. `eval` is from White's point of view.
 */
export function evalBarWhite(e: Eval, fen: string): number {
  if (e.mate !== undefined) {
    if (e.mate > 0) return 100;
    if (e.mate < 0) return 0;
    // Mate 0: the side to move is already checkmated.
    return sideToMove(fen) === 'white' ? 0 : 100;
  }
  return Math.round(winPercent(toCentipawns(e)) * 10) / 10;
}

/**
 * The eval as players write it, from White's point of view: "+1.3", "-0.4", "0.0",
 * "#3" (White mates in 3), "-#2" (Black mates in 2), "1-0" once Black is checkmated.
 */
export function formatEval(e: Eval, fen: string): string {
  if (e.mate !== undefined) {
    if (e.mate === 0) return sideToMove(fen) === 'white' ? '0-1' : '1-0';
    return e.mate > 0 ? `#${e.mate}` : `-#${-e.mate}`;
  }
  const pawns = e.cp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : '-'}${Math.abs(pawns).toFixed(1)}`;
}

/**
 * A UCI line written out in SAN with move numbers, as in a score sheet:
 * "12... Nxe4 13. Nxe4 d5". Stops at the first move that isn't legal.
 */
export function lineToSan(fen: string, uci: string[]): string {
  const steps = lineSteps(fen, uci);
  return steps
    .map((s, i) => (i === 0 || s.color === 'white' ? `${s.label} ${s.san}` : s.san))
    .join(' ');
}
