import { Chess, type Square } from 'chess.js';
import type { Color } from './eval';
import { playUci, toC, VALUE } from './tactics';

/*
 * What a line of moves does to one player's material, as pieces instead of a bare number
 * (decision D-090). Three things made the old number wrong or hard to read:
 * - it started after the played move, so a trade (Bxf6, Bxf6) read as "3 points worse off";
 * - it stopped wherever the engine's line stopped, often between a capture and the
 *   recapture;
 * - "3 points" doesn't say what is lost.
 */

const NAME: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
};
/** Biggest piece first, the order players name them in. */
const ORDER = ['q', 'r', 'b', 'n', 'p'];

export interface Balance {
  /** Pieces the player loses and wins over the line, after equal pieces cancel out. */
  lost: string[];
  won: string[];
  /** Won minus lost, in pawns. Promotions count as the new piece minus a pawn. */
  net: number;
  /** Who is checkmated at the end of the line, if anyone. */
  mated: Color | null;
}

/**
 * How many moves of the line can be counted. A line that ends on a capture the other side
 * can answer by taking back is cut before that last run of captures.
 */
function settledLength(fen: string, line: string[]): number {
  const chess = new Chess(fen);
  const captures: boolean[] = [];
  let lastTo = '';
  for (const uci of line) {
    const m = playUci(chess, uci);
    if (!m) break;
    captures.push(!!m.captured);
    lastTo = m.to;
  }
  let n = captures.length;
  if (!n || !captures[n - 1]) return n;
  const canTakeBack = chess.moves({ verbose: true }).some((m) => m.to === lastTo && m.captured);
  if (!canTakeBack) return n;
  while (n > 0 && captures[n - 1]) n--;
  return n;
}

/** What was taken in the exchange that was still going on when a line starts. */
export interface Exchange {
  /** The player's pieces taken in it. */
  lost: string[];
  /** The opponent's pieces taken in it. */
  won: string[];
}

/**
 * Plays `line` from `fen` and counts what `player` wins and loses. `before` is the exchange
 * that was going on when the line starts, so that taking back counts as evening things out
 * and not as winning a piece.
 */
export function lineBalance(
  fen: string,
  line: string[],
  player: Color,
  before: Exchange | null = null,
): Balance {
  const chess = new Chess(fen);
  const me = toC(player);
  const lost: string[] = [...(before?.lost ?? [])];
  const won: string[] = [...(before?.won ?? [])];
  let promoted = 0;
  for (const uci of line.slice(0, settledLength(fen, line))) {
    const m = playUci(chess, uci);
    if (!m) break;
    if (m.captured) (m.color === me ? won : lost).push(m.captured);
    if (m.promotion) promoted += (VALUE[m.promotion]! - 1) * (m.color === me ? 1 : -1);
  }
  // The same piece on both sides is a trade.
  for (const p of [...lost]) {
    const i = won.indexOf(p);
    if (i < 0) continue;
    won.splice(i, 1);
    lost.splice(lost.indexOf(p), 1);
  }
  const sum = (xs: string[]) => xs.reduce((s, p) => s + VALUE[p]!, 0);
  const full = new Chess(fen);
  for (const uci of line) if (!playUci(full, uci)) break;
  return {
    lost,
    won,
    net: sum(won) - sum(lost) + promoted,
    mated: full.isCheckmate() ? (full.turn() === 'w' ? 'white' : 'black') : null,
  };
}

/** "a rook and two pawns" */
export function pieceList(pieces: string[]): string {
  const parts = ORDER.flatMap((p) => {
    const n = pieces.filter((x) => x === p).length;
    if (!n) return [];
    return [n === 1 ? `a ${NAME[p]}` : `${['', '', 'two', 'three', 'four'][n] ?? n} ${NAME[p]}s`];
  });
  return parts.length < 2
    ? (parts[0] ?? '')
    : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

export function pieceName(type: string): string {
  return NAME[type] ?? 'king';
}

/** "a rook for a bishop", or just "a knight" when nothing comes back. */
export function exchangeText(gives: string[], gets: string[]): string {
  return gets.length ? `${pieceList(gives)} for ${pieceList(gets)}` : pieceList(gives);
}

/** The piece on a square before a move, or null: what a move to that square captures. */
export function capturedBy(fenBefore: string, uci: string): string | null {
  const chess = new Chess(fenBefore);
  const mover = chess.get(uci.slice(0, 2) as Square);
  const target = chess.get(uci.slice(2, 4) as Square);
  if (target && mover && target.color !== mover.color) return target.type;
  // En passant: a pawn that changes file onto an empty square.
  return mover?.type === 'p' && uci[0] !== uci[2] ? 'p' : null;
}
