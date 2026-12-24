import { forColor, toCentipawns, winPercent, type Color, type Eval } from './eval';

export type MistakeKind = 'blunder' | 'mistake' | 'missed_win';

/** One analyzed position in a game, as the engine saw it before a move was played. */
export interface AnalyzedPly {
  /** 0-based index of the move in the game. */
  ply: number;
  /** Who made the move. Without it: White on even plies, as in every normal game. */
  mover?: Color;
  /** Eval of the position before the move, White's view. */
  evalBefore: Eval;
  /** Eval of the position after the move that was actually played, White's view. */
  evalAfter: Eval;
  /** The move that was played and the engine's best move, both in UCI ("e2e4"). */
  playedUci: string;
  bestUci: string;
}

export interface Classification {
  kind: MistakeKind;
  /** Win chance (0-100) for the player who moved, before and after the move. */
  winBefore: number;
  winAfter: number;
  /** winBefore - winAfter. Always > 0 for a mistake. Used to weight puzzles. */
  drop: number;
}

/**
 * Thresholds, in percentage points of win chance lost.
 * Lichess uses 10 / 20 / 30 for inaccuracy / mistake / blunder. We skip inaccuracies:
 * they make poor puzzles and would flood the list. See docs/decisions.md D-010.
 */
export const MISTAKE_DROP = 20;
export const BLUNDER_DROP = 30;

/** A "missed win" means: before the move you were clearly winning, after it you weren't. */
export const WINNING = 70;
export const NOT_WINNING = 55;

/** Positions beyond this (in centipawns) are treated as already decided. */
export const DECIDED_CP = 600;

/**
 * Who moves at a ply. `first` made ply 0: White, except in a game set up with Black to move
 * (D-270). When the position is at hand, sideToMove is the surer way.
 */
export function moverOf(ply: number, first: Color = 'white'): Color {
  return (ply % 2 === 0) === (first === 'white') ? 'white' : 'black';
}

/** Whose turn it is in a FEN or a position key. */
export function sideToMove(fen: string): Color {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

/** Who makes ply 0 of a PGN: Black only when its FEN tag says so. */
export function firstMoverOf(pgn: string): Color {
  return /^\s*\[FEN "[^" ]+ b /m.test(pgn) ? 'black' : 'white';
}

/**
 * Score from the mover's view, in centipawns.
 * `sideToMove` is who is to move in the position the eval belongs to. We need it
 * for "mate 0" (side to move is checkmated), the one case the eval can't tell us.
 */
function evalForMover(e: Eval, mover: Color, sideToMove: Color): number {
  if (e.mate === 0) {
    // The side to move is mated. If that's the mover's opponent, the mover just won.
    return sideToMove === mover ? -10_000 : 10_000;
  }
  return forColor(toCentipawns(e), mover);
}

/**
 * Decides whether one move was a blunder, mistake or missed win. Returns null for a fine move.
 *
 * Steps:
 * 1. Convert both evals to the mover's point of view.
 * 2. Skip decided positions: if the mover was already lost (<= -6), nothing they play
 *    matters. If they were already winning big (>= +6) and are still clearly winning
 *    after the move (>= +3), they just took a slower road. Not worth a puzzle.
 * 3. Turn the scores into win chances and measure the drop.
 * 4. Missed win first (winning before, not winning after), then blunder, then mistake.
 */
export function classifyMove(p: AnalyzedPly): Classification | null {
  if (p.playedUci === p.bestUci) return null;

  const mover = p.mover ?? moverOf(p.ply);
  const opponent: Color = mover === 'white' ? 'black' : 'white';
  const before = evalForMover(p.evalBefore, mover, mover);
  const after = evalForMover(p.evalAfter, mover, opponent);

  if (before <= -DECIDED_CP) return null;
  if (before >= DECIDED_CP && after >= DECIDED_CP / 2) return null;

  const winBefore = winPercent(before);
  const winAfter = winPercent(after);
  const drop = winBefore - winAfter;

  let kind: MistakeKind | null = null;
  if (winBefore >= WINNING && winAfter < NOT_WINNING && drop >= MISTAKE_DROP) kind = 'missed_win';
  else if (drop >= BLUNDER_DROP) kind = 'blunder';
  else if (drop >= MISTAKE_DROP) kind = 'mistake';

  if (!kind) return null;
  return { kind, winBefore: round1(winBefore), winAfter: round1(winAfter), drop: round1(drop) };
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}
