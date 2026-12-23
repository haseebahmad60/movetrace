import type { DejaVuGame } from './deja-vu';
import type { Color } from './eval';
import { isSlip, visitAt, type SpotVisit } from './spots';

/*
 * The same mistake in nearly the same position (D-230).
 *
 * Exact positions stop repeating after a few moves: the opponent plays ...a6 a move earlier
 * and the key is different. But the player still makes the same wrong move for the same
 * reason. So slips are also grouped when the same move was played and the boards differ in
 * a few squares only.
 */

/** Squares that may differ between two slips with the same move. One moved piece is two squares. */
export const SAME_MISTAKE_SQUARES = 8;
/** Without the mistake as evidence, a position must be closer to count as the same test. */
export const NEAR_SQUARES = 4;
/** Two slips further apart than this in the game are not the same situation. */
const SAME_MISTAKE_PLIES = 4;
const NEAR_PLIES = 2;

export interface SameMistake {
  color: Color;
  /** One visit per game: the slip, or how the player did in a position close to one. */
  visits: SpotVisit[];
  /** The positions where the mistake was made. */
  slipKeys: Set<string>;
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
  board: string;
  /** The squares its move changed: a game can only repeat the mistake while these are the same. */
  touched: number[];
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
    return [{ visit, board, touched }];
  });
}

/** Mistakes made in two or more games, in the same or nearly the same position. */
export function sameMistakes(games: readonly DejaVuGame[]): SameMistake[] {
  const byMove = new Map<string, Slip[]>();
  for (const g of games)
    for (const slip of slipsOf(g)) {
      const id = `${g.color}|${plainSan(slip.visit.san)}`;
      const had = byMove.get(id);
      if (had) had.push(slip);
      else byMove.set(id, [slip]);
    }

  const out: SameMistake[] = [];
  for (const [id, slips] of byMove) {
    const [color, move] = id.split('|') as [Color, string];
    for (const group of groupSlips(slips)) {
      const slipOf = new Map(group.map((s) => [s.visit.gameId, s.visit]));
      const spots = [...new Map(group.map((s) => [s.board, s])).values()];
      const visits = games.flatMap((g) => {
        if (g.color !== color) return [];
        const slip = slipOf.get(g.id);
        if (slip) return slip;
        const visit = nearest(g, move, spots);
        if (!visit) return [];
        // The usual move, where it happens to be fine, doesn't show that anything was learned.
        const usual = plainSan(visit.san) === move && visit.drop !== null && !isSlip(visit.drop);
        return usual ? { ...visit, neutral: true } : visit;
      });
      out.push({ color, visits, slipKeys: new Set(group.map((s) => s.visit.key)) });
    }
  }
  return out;
}

/**
 * Groups slips with the same move around the one with the most others near it, then the
 * same with what is left. One slip per game, and only groups from two or more games.
 */
function groupSlips(slips: readonly Slip[]): Slip[][] {
  if (slips.length < 2) return [];
  const near = slips.map((a) =>
    slips.filter(
      (b) =>
        Math.abs(a.visit.ply - b.visit.ply) <= SAME_MISTAKE_PLIES &&
        squaresApart(a.board, b.board, SAME_MISTAKE_SQUARES) <= SAME_MISTAKE_SQUARES,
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
function nearest(g: DejaVuGame, move: string, slips: readonly Slip[]): SpotVisit | null {
  let found: SpotVisit | null = null;
  let least = Infinity;
  for (const s of slips)
    for (let gap = -NEAR_PLIES; gap <= NEAR_PLIES; gap += 2) {
      const ply = s.visit.ply + gap;
      if (!g.fens[ply]) continue;
      const board = boardAt(g, ply);
      if (s.touched.some((i) => board[i] !== s.board[i])) continue;
      const apart = squaresApart(board, s.board, NEAR_SQUARES);
      if (apart > NEAR_SQUARES) continue;
      const usual = plainSan(g.sans?.[ply] ?? '') === move;
      const rank = (usual ? 0 : 100) + apart * 10 + Math.abs(gap);
      if (rank >= least) continue;
      const visit = visitAt(g, ply);
      if (!visit) continue;
      found = visit;
      least = rank;
    }
  return found;
}
