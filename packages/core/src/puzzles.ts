import { winPercent, forColor, toCentipawns, type Color, type Eval } from './eval';
import { MISTAKE_DROP, type MistakeKind } from './classify';
import type { Mistake } from './mistakes';
import type { RuleDraw } from './repetition';
import { INACCURACY_DROP } from './review';
import {
  estimatePuzzleRating,
  maxPuzzleMoves,
  puzzleThemes,
  WON_ENOUGH_CP,
  type PuzzleTheme,
} from './puzzle-themes';

/** A puzzle is a mistake seen from the other side: find the move you should have played. */
export interface Puzzle {
  /** Same id as the mistake it came from: "<gameId>:<ply>". */
  id: string;
  gameId: string;
  ply: number;
  fen: string;
  solutionUci: string;
  /**
   * The engine's line from the puzzle's position, starting with the solution. While the
   * player follows it, the opponent answers with its moves (D-170). Empty when the mistake
   * has no stored line yet.
   */
  line: string[];
  /** The move played in the game: the mistake. Never a correct answer (D-083). */
  playedUci: string;
  /** That move ended the game in a draw by this rule (D-274). */
  drawnBy?: RuleDraw;
  kind: MistakeKind;
  /** How much win chance the real move lost. */
  weight: number;
  /** Win chance (0-100) for the side to move with the best move: the first step's baseline. */
  bestWin: number;
  /** The same after the move played in the game. */
  gameWin: number;
  /**
   * How many player moves the puzzle asks for (maxPuzzleMoves, the one length rule). It
   * can end sooner only when the player wins another way than the engine's line.
   */
  moves: number;
  /** True when the mistake happened in a position or structure the player keeps reaching. */
  dejaVu: boolean;
  /** True when the player has tried this puzzle before, so a repeat says that it is one. */
  tried?: boolean;
  /** How many first moves count as right, up to GOOD_MOVES_SEARCHED (D-550). */
  goodMoves?: number;
  /** What the puzzle is about: tactics, mate in N, phase, length (D-055). */
  themes: PuzzleTheme[];
  /** Estimated difficulty, on the same scale as the player's puzzle rating (D-055). */
  rating: number;
}

/** Deja vu puzzles count this many times as much as others of their game (D-028). */
export const DEJA_VU_BOOST = 2;

/**
 * Marks the puzzles whose mistake happened in a repeated position or pawn structure,
 * and multiplies their weight so they come up more often.
 */
export function markDejaVu<T extends Pick<Puzzle, 'id' | 'weight' | 'dejaVu'>>(
  puzzles: T[],
  isRepeated: (puzzleId: string) => boolean,
): T[] {
  return puzzles.map((p) =>
    isRepeated(p.id) ? { ...p, dejaVu: true, weight: p.weight * DEJA_VU_BOOST } : p,
  );
}

/**
 * How many games the player has played since each game: 0 for the last one (D-653). A game that
 * isn't here counts as older than all of them. `gameIds` are the player's games, newest first.
 */
export function gamesSince(gameIds: readonly string[]): (gameId: string) => number {
  const since = new Map(gameIds.map((id, i) => [id, i]));
  return (id) => since.get(id) ?? gameIds.length;
}

/**
 * `gameRating` is the player's rating in the mistake's game; `fallbackRating` stands in
 * when that game has none (the player's usual rating, see startRating).
 */
export function puzzleFromMistake(
  m: Mistake,
  gameRating: number | null = null,
  fallbackRating = 1500,
): Puzzle {
  const themes = puzzleThemes(m);
  return {
    id: `${m.gameId}:${m.ply}`,
    gameId: m.gameId,
    ply: m.ply,
    fen: m.fenBefore,
    solutionUci: m.bestUci,
    line: m.bestLine?.[0] === m.bestUci ? m.bestLine : [],
    playedUci: m.playedUci,
    ...(m.drawnBy && { drawnBy: m.drawnBy }),
    kind: m.kind,
    weight: m.drop,
    bestWin: m.winBefore,
    gameWin: m.winAfter,
    moves: maxPuzzleMoves(m),
    dejaVu: false,
    ...(m.goodMoves && { goodMoves: m.goodMoves }),
    themes,
    rating: estimatePuzzleRating(m, themes, gameRating, fallbackRating),
  };
}

/** At least this many other puzzles between two from the same game. */
export const GAME_GAP = 10;

/**
 * New puzzles in the order to show them (D-653): each place takes the newest game that is not
 * among the last `gap` puzzles, and from that game the mistake that cost the most. So a player
 * who has just analyzed some games starts with those, and two puzzles from one game are still
 * far apart. When only recent games are left, the one used longest ago is next.
 */
export function newestFirst<T extends Pick<Puzzle, 'gameId' | 'weight'>>(
  puzzles: readonly T[],
  since: (gameId: string) => number,
  limit = Infinity,
  gap = GAME_GAP,
): T[] {
  const byGame = new Map<string, T[]>();
  for (const p of puzzles) byGame.set(p.gameId, [...(byGame.get(p.gameId) ?? []), p]);
  const games = [...byGame]
    .sort(([a], [b]) => since(a) - since(b))
    .map(([id, list]) => ({ id, left: list.sort((a, b) => b.weight - a.weight), last: -Infinity }));
  const out: T[] = [];
  let waiting = puzzles.length;
  while (games.length && out.length < limit) {
    const free = games.filter((g) => out.length - g.last > gap);
    // A game with k puzzles needs (k - 1) * (gap + 1) + 1 places. When hardly more are left, it
    // goes first, or its puzzles would stand close together at the end.
    const need = (g: (typeof games)[number]) => (g.left.length - 1) * (gap + 1) + 1;
    const tight = free.filter((g) => need(g) + gap + 1 >= waiting);
    const game = tight.length
      ? tight.reduce((a, b) => (need(b) > need(a) ? b : a))
      : (free[0] ?? games.reduce((a, b) => (b.last < a.last ? b : a)));
    out.push(game.left.shift()!);
    waiting--;
    game.last = out.length - 1;
    if (!game.left.length) games.splice(games.indexOf(game), 1);
  }
  return out;
}

/** While new puzzles last, every REVIEW_EVERY-th puzzle of the daily queue is a review (D-220). */
export const REVIEW_EVERY = 3;

/**
 * Mixes due reviews into new puzzles, with a review in every REVIEW_EVERY-th place. So most
 * puzzles are ones the player hasn't seen (D-220), and a big backlog of new puzzles still
 * can't bury the reviews (D-081). Both lists keep their own order. When one runs out, the other goes on.
 *
 * Each place takes the first puzzle whose game is not among the last `gap` games, from the
 * list whose turn it is, else from the other list. If every game is recent, the first
 * puzzle of the list whose turn it is goes in anyway.
 */
export function mixReviewsAndNew<T extends { gameId: string }>(
  reviews: readonly T[],
  fresh: readonly T[],
  gap = GAME_GAP,
): T[] {
  const lists: [T[], T[]] = [[...reviews], [...fresh]];
  const out: T[] = [];
  while (lists[0].length || lists[1].length) {
    const turn = (out.length + 1) % REVIEW_EVERY === 0 ? 0 : 1;
    const order = (turn ? [lists[1], lists[0]] : lists).filter((l) => l.length > 0);
    const recent = new Set(out.slice(-gap).map((p) => p.gameId));
    let from = order[0]!;
    let at = 0;
    for (const list of order) {
      const i = list.findIndex((p) => !recent.has(p.gameId));
      if (i < 0) continue;
      from = list;
      at = i;
      break;
    }
    out.push(from.splice(at, 1)[0]!);
  }
  return out;
}

/** Grouped order: all puzzles of one game together, in move order. The newest game comes first. */
export function groupedByGame<T extends Pick<Puzzle, 'gameId' | 'ply'>>(
  puzzles: readonly T[],
  since: (gameId: string) => number,
): T[] {
  return [...puzzles].sort(
    (a, b) =>
      since(a.gameId) - since(b.gameId) || a.gameId.localeCompare(b.gameId) || a.ply - b.ply,
  );
}

export type Outcome = 'win' | 'draw' | 'loss';

/** Win chance (0-100) for `mover`. Mate 0 here means `mover` just delivered mate. */
export function winFor(e: Eval, mover: 'white' | 'black'): number {
  if (e.mate === 0) return 100;
  return winPercent(forColor(toCentipawns(e), mover));
}

/** Expected result from a win chance. */
export function outcomeOfWin(w: number): Outcome {
  if (w >= 70) return 'win';
  if (w <= 30) return 'loss';
  return 'draw';
}

/** Expected result for `mover`, from an eval. */
export function outcomeOf(e: Eval, mover: 'white' | 'black'): Outcome {
  return outcomeOfWin(winFor(e, mover));
}

const RANK: Record<Outcome, number> = { loss: 0, draw: 1, win: 2 };

/**
 * Does a move other than the solution keep the result? In a puzzle such a move is not a
 * miss, but it is the answer only when it is also a goodAnswer (D-190). It keeps the result
 * if the engine says
 * 1. it leads to the same expected result (win, draw or loss) as the solution, or better, and
 * 2. it would not itself count as a mistake (loses less than MISTAKE_DROP win chance).
 * Rule 2 stops the original mistake from being accepted when it lands just inside
 * the same bucket.
 *
 * `expectedWin` is the mover's win chance with the best move *at this step of the line*
 * (see `stepBaseline`): the mistake's winBefore on the first move, and the engine's eval
 * of the new position on later moves. Comparing a later move with the first position's
 * win chance would accept real mistakes once the player is far ahead, and reject good
 * moves once the position got harder (decision D-057).
 * `moveEval` is the engine's eval after the player's move, White's view.
 * `moveEval` with mate 0 means the player's move delivered checkmate.
 */
export function keepsResult(mover: Color, expectedWin: number, moveEval: Eval): boolean {
  if (moveEval.mate === 0) return true;
  const moveWin = winFor(moveEval, mover);
  const sameOrBetter = RANK[outcomeOfWin(moveWin)] >= RANK[outcomeOfWin(expectedWin)];
  const notAMistake = expectedWin - moveWin < MISTAKE_DROP;
  return sameOrBetter && notAMistake;
}

/**
 * Is a move as good as an answer has to be? It must lose less win chance than an inaccuracy
 * does (INACCURACY_DROP). One rule for puzzles (D-190), "Learn from your mistakes" (D-094),
 * drills and mistakes you play out, so the same move gets the same verdict everywhere.
 */
export function goodAnswer(mover: Color, expectedWin: number, moveEval: Eval): boolean {
  if (moveEval.mate === 0) return true;
  return expectedWin - winFor(moveEval, mover) < INACCURACY_DROP;
}

/** A move that loses less than this is never a miss (D-244). */
export const CLOSE_DROP = 15;

/**
 * Not an answer, but too good to count as a miss: the move keeps the result, or it loses so
 * little that a stronger engine might accept it. The result alone is a hard line: 32% to 21%
 * "loses" a draw, 29% to 18% doesn't.
 */
export function closeAnswer(mover: Color, expectedWin: number, moveEval: Eval): boolean {
  return (
    keepsResult(mover, expectedWin, moveEval) || expectedWin - winFor(moveEval, mover) < CLOSE_DROP
  );
}

/**
 * The baseline for one step of a puzzle line: the win chance (0-100) of the side to move
 * when it plays the engine's best move. `bestEval` is the engine's eval of the step's
 * position (White's view), which is also the eval after its best move.
 */
export function stepBaseline(bestEval: Eval, mover: 'white' | 'black'): number {
  return winFor(bestEval, mover);
}

/**
 * Should the puzzle go on after the engine's reply, once the player has left the engine's
 * line with another good move? On the line it always runs to the end (nextStep, D-170). `movesDone` is how many player moves
 * are already solved, `maxMoves` the puzzle's length (maxPuzzleMoves), `bestEval` the
 * engine's eval of the position the player now faces (White's view).
 * Returns that step's baseline, or null when the puzzle is complete:
 * - the player already made every move the puzzle asks for, or
 * - the player is up by WON_ENOUGH_CP with no mate on the board, so the rest is easy.
 * A forced mate always goes on (up to maxMoves), even far ahead in material.
 */
export function continueLine(
  bestEval: Eval,
  mover: 'white' | 'black',
  movesDone: number,
  maxMoves: number,
): { expectedWin: number } | null {
  if (movesDone >= maxMoves) return null;
  if (bestEval.mate === undefined && forColor(bestEval.cp, mover) >= WON_ENOUGH_CP) return null;
  return { expectedWin: stepBaseline(bestEval, mover) };
}
