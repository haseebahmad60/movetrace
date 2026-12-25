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
   * One visit per game where the mistake was possible: what went wrong in one of `slipKeys`,
   * or how the player did right there or in a position close to it. Where the usual move is
   * fine, nothing can go wrong and nothing can be learned, so those games are left out (D-521).
   */
  visits: SpotVisit[];
  /** Close positions where the engine has not said yet if the usual move goes wrong there. */
  untested: MoveTest[];
  /** The positions where the mistake was made. No other entry has them (D-529). */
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

const EMPTY = Array.from({ length: 9 }, (_, n) => '.'.repeat(n));

/** The 64 squares as a string, "." for an empty one. */
export function boardSquares(fen: string): string {
  let squares = '';
  for (const ch of fen) {
    if (ch === ' ') break;
    if (ch !== '/') squares += ch >= '1' && ch <= '8' ? EMPTY[Number(ch)]! : ch;
  }
  return squares;
}

const START = boardSquares('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w');

/**
 * How many squares differ between two boards that are nearly the same, or null. At most `max`
 * may differ, and no more than have changed in the same way since the start of the game
 * (D-529). In the first moves everything is close: 1. e4 d5 and 1. e4 e5 differ in four
 * squares, but only two are the same change.
 */
export function squaresApart(a: string, b: string, max: number): number | null {
  let apart = 0;
  let shared = 0;
  for (let i = 0; i < 64; i++)
    if (a[i] === b[i]) shared += Number(a[i] !== START[i]);
    else if (++apart > max) return null;
  return apart <= shared ? apart : null;
}

/** One wrong move in one position, with every game that played it there. */
interface Slip {
  color: Color;
  /** The position, as in SpotVisit. */
  key: string;
  ply: number;
  board: string;
  san: string;
  /** The move in UCI, and its name for grouping (readMove). */
  uci: string;
  id: string;
  /** The squares its move changed: a game can only repeat the mistake while these are the same. */
  touched: number[];
  visits: SpotVisit[];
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

/** Everything that went wrong, by position. */
function slipsOf(games: readonly DejaVuGame[]): Map<string, Slip[]> {
  const slips = new Map<string, Slip[]>();
  for (const g of games)
    g.drops?.forEach((drop, ply) => {
      const visit = isSlip(drop) ? visitAt(g, ply) : null;
      const next = g.fens[ply + 1];
      // The last move of a game has no position after it. It ended the game, so it can stay out.
      if (!visit || !next) return;
      const { key, san } = visit;
      const here = slips.get(key) ?? [];
      const had = here.find((s) => s.san === san);
      if (had) {
        // A game can come back to the same position. The first time counts.
        if (had.visits.at(-1)!.gameId !== g.id) had.visits.push(visit);
        return;
      }
      const board = boardSquares(visit.fen);
      const after = boardSquares(next);
      const touched = [...board].flatMap((piece, i) => (piece === after[i] ? [] : [i]));
      if (!touched.length) return;
      const move = readMove(board, after, touched, g.color);
      here.push({ color: g.color, key, ply, board, san, ...move, touched, visits: [visit] });
      slips.set(key, here);
    });
  return slips;
}

/** The engine's answers, by moveTestKey. In more than half of them the move was fine (D-241). */
export type MoveTests = ReadonlyMap<string, boolean>;

export const moveTestKey = (t: Pick<MoveTest, 'fen' | 'uci'>) =>
  `${t.fen.split(' ', 4).join(' ')}|${t.uci}`;

/** Does a move that takes the win chance from `before` to `after` count as going wrong? */
export const goesWrong = (before: number, after: number) =>
  before - after >= INACCURACY_DROP && !(before >= WON && after >= STILL_WON);

/** A position with the player to move, and the games that had it at this ply. */
interface Seen {
  fen: string;
  board: string;
  games: DejaVuGame[];
}

/** The positions of the player at these plies, each once: in the opening many games share one. */
function seenAt(games: readonly DejaVuGame[], plies: ReadonlySet<number>): Map<string, Seen[]> {
  const byPly = new Map<string, Map<string, Seen>>();
  for (const g of games)
    for (const ply of plies) {
      const fen = g.fens[ply];
      if (!fen) continue;
      const at = `${g.color}|${ply}`;
      const seen = byPly.get(at) ?? new Map<string, Seen>();
      byPly.set(at, seen);
      const had = seen.get(fen);
      if (had) had.games.push(g);
      else seen.set(fen, { fen, board: boardSquares(fen), games: [g] });
    }
  return new Map([...byPly].map(([at, seen]) => [at, [...seen.values()]]));
}

const NEAR_GAPS = [-NEAR_PLIES, 0, NEAR_PLIES];

/** Mistakes made in two or more games, in the same or nearly the same position. */
export function sameMistakes(
  games: readonly DejaVuGame[],
  tests: MoveTests = new Map(),
): SameMistake[] {
  const slips = slipsOf(games);
  const groups = groupSlips([...slips.values()].map(usualSlip));
  const seen = seenAt(
    games,
    new Set(groups.flat().flatMap((s) => NEAR_GAPS.map((n) => s.ply + n))),
  );
  return groups.map((group) => {
    const { color } = group[0]!;
    const slipKeys = new Set(group.map((s) => s.key));
    // One spelling for the whole group, so "Nd2" and "Nbd2" are counted together.
    const move = group.map((s) => plainSan(s.san)).sort((a, b) => a.length - b.length)[0]!;
    // All that went wrong in these positions. In each game the usual mistake counts first.
    const usual = group.flatMap((s) => s.visits.map((v) => ({ ...v, move })));
    const other = group.flatMap((s) => slips.get(s.key)!.flatMap((x) => (x === s ? [] : x.visits)));
    const visits = new Map<string, SpotVisit>();
    for (const list of [usual, other])
      for (const v of list.sort((a, b) => a.ply - b.ply))
        if (!visits.has(v.gameId)) visits.set(v.gameId, v);

    const untested = new Map<string, MoveTest>();
    for (const { visit, usual, uci } of nearest(group, seen, visits)) {
      // The usual move, where it happens to be fine, doesn't show that anything was learned.
      // And what went wrong in another position is no part of this mistake (D-529).
      if (visit.drop === null || usual || visit.slip) continue;
      if (slipKeys.has(visit.key)) {
        visits.set(visit.gameId, visit);
        continue;
      }
      // Another move, where the usual one was fine as well, doesn't show it either.
      const test = { fen: visit.fen, uci, color, win: visit.win! };
      const wrongHere = tests.get(moveTestKey(test));
      if (wrongHere) visits.set(visit.gameId, visit);
      else if (wrongHere === undefined) untested.set(moveTestKey(test), test);
    }
    return { color, visits: [...visits.values()], untested: [...untested.values()], slipKeys };
  });
}

/**
 * The same move goes wrong in both. For the same reason? The engine punishes both with the
 * same answer, or, when the boards are closer, it plays the same better move in both (D-529).
 */
function sameReason(a: Slip, b: Slip): boolean {
  const both = (of: 'reply' | 'best') =>
    a.visits.some((v) => v[of] !== null && b.visits.some((w) => w[of] === v[of]));
  const max = both('reply') ? SAME_ANSWER_SQUARES : both('best') ? NEAR_SQUARES : 0;
  return max > 0 && squaresApart(a.board, b.board, max) !== null;
}

const gamesOf = (slips: readonly Slip[]) =>
  new Set(slips.flatMap((s) => s.visits.map((v) => v.gameId)));

const costOf = (slips: readonly Slip[]) =>
  slips.reduce((sum, s) => sum + s.visits.reduce((x, v) => x + v.drop!, 0), 0);

/** The usual mistake in a position, chosen like `Spot.habit`. */
function usualSlip(here: readonly Slip[]): Slip {
  const again = (s: Slip) => Number(s.visits.length > 1);
  return [...here].sort((a, b) => again(b) - again(a) || costOf([b]) - costOf([a]))[0]!;
}

/**
 * Groups usual mistakes around the one that cost the most together with the others near it,
 * then the same with what is left. Only groups from two or more games.
 */
function groupSlips(slips: readonly Slip[]): Slip[][] {
  const byMove = new Map<string, Slip[]>();
  for (const s of slips) {
    const id = `${s.color}|${s.id}`;
    byMove.set(id, [...(byMove.get(id) ?? []), s]);
  }
  const around = [...byMove.values()].flatMap((list) =>
    list.map((center) => {
      const near = list.filter(
        (s) =>
          s === center ||
          (Math.abs(center.ply - s.ply) <= SAME_MISTAKE_PLIES && sameReason(center, s)),
      );
      return { center, near, cost: costOf(near) };
    }),
  );
  const used = new Set<Slip>();
  const out: Slip[][] = [];
  for (const { center, near } of around.sort((a, b) => b.cost - a.cost)) {
    if (used.has(center)) continue;
    const group = near.filter((s) => !used.has(s));
    if (gamesOf(group).size < 2) continue;
    group.forEach((s) => used.add(s));
    out.push(group);
  }
  return out;
}

/**
 * How the games that are not in `known` did in a position close to one of the slips. The same
 * position comes first. Then a ply where the usual move was played, because it is what the
 * player did when they could repeat the mistake; then the closest position; then the same
 * move number.
 */
function nearest(
  group: readonly Slip[],
  seen: ReadonlyMap<string, Seen[]>,
  known: ReadonlyMap<string, unknown>,
): { visit: SpotVisit; usual: boolean; uci: string }[] {
  const found = new Map<string, { visit: SpotVisit; usual: boolean; uci: string; rank: number }>();
  for (const s of group)
    for (const gap of NEAR_GAPS) {
      const ply = s.ply + gap;
      for (const { fen, board, games } of seen.get(`${s.color}|${ply}`) ?? []) {
        if (s.touched.some((i) => board[i] !== s.board[i])) continue;
        const apart = squaresApart(board, s.board, NEAR_SQUARES);
        if (apart === null) continue;
        for (const g of games) {
          if (known.has(g.id)) continue;
          const usual = sameMove(fen, g.sans?.[ply] ?? '', s.uci);
          const rank = (usual || !apart ? 0 : 100) + apart * 10 + Math.abs(gap);
          if (rank >= (found.get(g.id)?.rank ?? Infinity)) continue;
          const visit = visitAt(g, ply);
          if (visit) found.set(g.id, { visit, usual, uci: s.uci, rank });
        }
      }
    }
  return [...found.values()];
}
