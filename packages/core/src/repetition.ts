import type { GamePly } from './game';
import { positionKey } from './position-key';

/*
 * Draws by the rules (D-274). A single position doesn't show how often it was on the board,
 * so an engine that only gets the position can call a drawn game winning.
 */

/** A draw the rules make: the third time in one position, or fifty moves without progress. */
export type RuleDraw = 'repetition' | 'fifty_moves';

/** A position and the moves that led to it, as UCI's "position fen ... moves ..." wants it. */
export interface PositionHistory {
  fen: string;
  moves: string[];
}

const halfmoves = (fen: string) => Number(fen.split(' ')[4]);

/**
 * How each position of the game came about: before every ply, and the final one. It goes
 * back to the last capture or pawn move, because nothing before that can come back.
 */
export function positionHistories(plies: readonly GamePly[]): PositionHistory[] {
  if (!plies.length) return [];
  const fens = [...plies.map((p) => p.fenBefore), plies.at(-1)!.fenAfter];
  let start = 0;
  return fens.map((fen, i) => {
    if (halfmoves(fen) === 0) start = i;
    return { fen: fens[start]!, moves: plies.slice(start, i).map((p) => p.uci) };
  });
}

/** Does any position come up twice? Only then can the history change what the engine says. */
export function hasRepetition(keys: readonly string[]): boolean {
  return new Set(keys).size < keys.length;
}

/**
 * The rule that made the final position a draw, if one did. The engine can't tell: it scores
 * the moves that could follow, but the game is over. Only the final position counts, since a
 * site that lets play go on did not end the game there.
 */
export function drawAtEnd(plies: readonly GamePly[]): RuleDraw | null {
  const last = plies.at(-1);
  if (!last || last.san.endsWith('#')) return null;
  const end = positionKey(last.fenAfter);
  const before = plies.filter((p) => positionKey(p.fenBefore) === end).length;
  if (before >= 2) return 'repetition';
  return halfmoves(last.fenAfter) >= 100 ? 'fifty_moves' : null;
}
