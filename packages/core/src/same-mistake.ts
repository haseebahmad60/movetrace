import type { DejaVuGame } from './deja-vu';
import type { Color } from './eval';
import { INACCURACY_DROP } from './review';
import { isSlip, sameMove, STILL_WON, visitAt, WON, type SpotVisit } from './spots';

/*
 * The same mistake in nearly the same position (D-230).
 *
 * Exact positions stop repeating after a few moves: the opponent plays ...a6 a move earlier
 * and the key is different. But the player still makes the same wrong move for the same
 * reason. So slips are also grouped when the same move was played and the boards differ in
 * a few squares only.
 */

/** Squares that may differ when the engine punishes both slips with the same answer. */
export const SAME_ANSWER_SQUARES = 8;
/**
 * Squares that may differ without that evidence. One moved piece is two squares. Measured
 * (D-241): this close, the same punishment works in just over half of the pairs, and at
 * 7 or 8 squares in 2 of 10.
 */
export const NEAR_SQUARES = 4;
/** Two slips further apart than this in the game are not the same situation. */
const SAME_MISTAKE_PLIES = 4;
const NEAR_PLIES = 2;

export interface SameMistake {
  color: Color;
  /**
   * One visit per game where the mistake was possible: the slip, or how the player did in a
   * position close to one. Where the usual move is fine, nothing can go wrong and nothing can
   * be learned, so those games are left out (D-521).
   */
  visits: SpotVisit[];
  /** Close positions where the engine has not said yet if the usual move goes wrong there. */
  untested: MoveTest[];
  /** The positions where the mistake was made. */
  slipKeys: Set<string>;
}

/** Would the usual mistake go wrong in this position too? The engine has to say it (D-241). */
export interface MoveTest {
  fen: string;
  uci: string;
  color: Color;
  /** Win chance before the move. */
  win: number;
}

/** The 64 squares as a string, "." for an empty one. */
export function boardSquares(fen: string): string {
  return fen
    .slice(0, fen.indexOf(' '))
    .replace(/\//g, '')
    .replace(/\d/g, (d) => '.'.repeat(Number(d)));
}

/** How many squares differ, or max + 1 as soon as there are more than `max`. */
export function squaresApart(a: string, b: string, max: number): number {
  let n = 0;
  for (let i = 0; i < 64; i++) if (a[i] !== b[i] && ++n > max) break;
  return n;
}

/** Kept as long as the game itself, because every filter change asks for the same boards. */
const boards = new WeakMap<DejaVuGame, string[]>();

function boardAt(g: DejaVuGame, ply: number): string {
  let list = boards.get(g);
  if (!list) boards.set(g, (list = []));
  return (list[ply] ??= boardSquares(g.fens[ply]!));
}

interface Slip {
  visit: SpotVisit;
  /** The move in UCI, and its name for grouping (readMove). */
  uci: string;
  id: string;
  board: string;
  /** The squares its move changed: a game can only repeat the mistake while these are the same. */
  touched: number[];
}

const squareName = (i: number) => 'abcdefgh'[i % 8]! + (8 - Math.floor(i / 8));

/**
 * The move between two boards, in UCI, with the piece in front and an "x" for a capture:
 * "Nb1d2", "Pe4d5x". SAN can't name a move across games: "Nd2" and "Nbd2" can be the same
 * knight move, and "Nd2" from f3 another one (D-242).
 */
function readMove(before: string, after: string, touched: number[], color: Color) {
  const own = (c: string) => c !== '.' && (c === c.toUpperCase()) === (color === 'white');
  const left = touched.filter((i) => own(before[i]!));
  // Castling moves two pieces; it is the king's move.
  const from = left.find((i) => before[i]!.toUpperCase() === 'K') ?? left[0]!;
  const same = touched.find((i) => after[i] === before[from]);
  // No such piece arrived: a pawn became something else.
  const to = same ?? touched.find((i) => own(after[i]!))!;
  const uci =
    squareName(from) + squareName(to) + (same === undefined ? after[to]!.toLowerCase() : '');
  return { uci, id: `${before[from]}${uci}${before[to] === '.' ? '' : 'x'}` };
}

const plainSan = (san: string) => san.replace(/[+#]$/, '');

function slipsOf(g: DejaVuGame): Slip[] {
  return (g.drops ?? []).flatMap((drop, ply) => {
    const visit = isSlip(drop) ? visitAt(g, ply) : null;
    // The last move of a game has no position after it. It ended the game, so it can stay out.
    if (!visit || !g.fens[ply + 1]) return [];
    const board = boardAt(g, ply);
    const after = boardAt(g, ply + 1);
    const touched = [...board].flatMap((piece, i) => (piece === after[i] ? [] : [i]));
    if (!touched.length) return [];
    return [{ visit, board, touched, ...readMove(board, after, touched, g.color) }];
  });
}

/** The engine's answers, by moveTestKey. In more than half of them the move was fine (D-241). */
export type MoveTests = ReadonlyMap<string, boolean>;

export const moveTestKey = (t: Pick<MoveTest, 'fen' | 'uci'>) =>
  `${t.fen.split(' ', 4).join(' ')}|${t.uci}`;

/** Does a move that takes the win chance from `before` to `after` count as going wrong? */
export const goesWrong = (before: number, after: number) =>
  before - after >= INACCURACY_DROP && !(before >= WON && after >= STILL_WON);

/** Mistakes made in two or more games, in the same or nearly the same position. */
export function sameMistakes(
  games: readonly DejaVuGame[],
  tests: MoveTests = new Map(),
): SameMistake[] {
  const byMove = new Map<string, Slip[]>();
  for (const g of games)
    for (const slip of slipsOf(g)) {
      const id = `${g.color}|${slip.id}`;
      const had = byMove.get(id);
      if (had) had.push(slip);
      else byMove.set(id, [slip]);
    }

  const out: SameMistake[] = [];
  for (const [id, slips] of byMove) {
    const color = id.split('|')[0] as Color;
    for (const group of groupSlips(slips)) {
      const slipOf = new Map(group.map((s) => [s.visit.gameId, s.visit]));
      const spots = [...new Map(group.map((s) => [s.board, s])).values()];
      // One spelling for the whole group, so "Nd2" and "Nbd2" are counted together.
      const move = group.map((s) => plainSan(s.visit.san)).sort((a, b) => a.length - b.length)[0]!;
      const slipKeys = new Set(group.map((s) => s.visit.key));
      const untested: MoveTest[] = [];
      const visits = games.flatMap((g) => {
        if (g.color !== color) return [];
        const slip = slipOf.get(g.id);
        if (slip) return { ...slip, move };
        const found = nearest(g, spots);
        if (!found || found.visit.drop === null) return [];
        const { visit, usual, uci } = found;
        if (isSlip(visit.drop)) return usual ? { ...visit, move } : visit;
        // The usual move, where it happens to be fine, doesn't show that anything was learned.
        if (usual) return [];
        if (slipKeys.has(visit.key)) return visit;
        // Another move, where the usual one was fine as well, doesn't show it either.
        const test = { fen: visit.fen, uci, color, win: visit.win! };
        const wrongHere = tests.get(moveTestKey(test));
        if (wrongHere === undefined) untested.push(test);
        return wrongHere ? visit : [];
      });
      out.push({ color, visits, untested, slipKeys });
    }
  }
  return out;
}

/** The same move goes wrong in both. Is it likely for the same reason? */
function sameReason(a: Slip, b: Slip): boolean {
  const sameAnswer = a.visit.reply !== null && a.visit.reply === b.visit.reply;
  const max = sameAnswer ? SAME_ANSWER_SQUARES : NEAR_SQUARES;
  return squaresApart(a.board, b.board, max) <= max;
}

/**
 * Groups slips with the same move around the one with the most others near it, then the
 * same with what is left. One slip per game, and only groups from two or more games.
 */
function groupSlips(slips: readonly Slip[]): Slip[][] {
  if (slips.length < 2) return [];
  const near = slips.map((a) =>
    slips.filter(
      (b) => Math.abs(a.visit.ply - b.visit.ply) <= SAME_MISTAKE_PLIES && sameReason(a, b),
    ),
  );
  const used = new Set<Slip>();
  const out: Slip[][] = [];
  for (const list of near.sort((a, b) => b.length - a.length)) {
    const byGame = new Map<string, Slip>();
    for (const s of list)
      if (!used.has(s) && !byGame.has(s.visit.gameId)) byGame.set(s.visit.gameId, s);
    if (byGame.size < 2) continue;
    const group = [...byGame.values()];
    group.forEach((s) => used.add(s));
    out.push(group);
  }
  return out;
}

/**
 * How a game without the slip did in a position close to one of the slips, or null when it
 * never had one. A ply where the usual move was played comes first, because it is what
 * the player did when they could repeat the mistake; then the closest position; then the
 * same move number.
 */
function nearest(
  g: DejaVuGame,
  slips: readonly Slip[],
): { visit: SpotVisit; usual: boolean; uci: string } | null {
  let found: { visit: SpotVisit; usual: boolean; uci: string } | null = null;
  let least = Infinity;
  for (const s of slips)
    for (let gap = -NEAR_PLIES; gap <= NEAR_PLIES; gap += 2) {
      const ply = s.visit.ply + gap;
      const fen = g.fens[ply];
      if (!fen) continue;
      const board = boardAt(g, ply);
      if (s.touched.some((i) => board[i] !== s.board[i])) continue;
      const apart = squaresApart(board, s.board, NEAR_SQUARES);
      if (apart > NEAR_SQUARES) continue;
      const usual = sameMove(fen, g.sans?.[ply] ?? '', s.uci);
      const rank = (usual ? 0 : 100) + apart * 10 + Math.abs(gap);
      if (rank >= least) continue;
      const visit = visitAt(g, ply);
      if (!visit) continue;
      found = { visit, usual, uci: s.uci };
      least = rank;
    }
  return found;
}
