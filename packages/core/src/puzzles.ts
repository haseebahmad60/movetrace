import { winPercent, forColor, toCentipawns, type Color, type Eval } from './eval';
import { MISTAKE_DROP, type MistakeKind } from './classify';
import type { Mistake } from './mistakes';
import type { Rng } from './random';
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
  /** How much win chance the real move lost (the queue also counts how fresh it is, D-526). */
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

/** Deja vu puzzles count this many times as much in the shuffled order (decision D-028). */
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

/** A mistake that is this many games old counts half as much as one from the last game. */
export const FADE_GAMES = 100;

/**
 * How fresh a mistake is, from 1 down to 0 (D-526). New puzzles are picked by what they cost
 * times this, so they show how the player plays now. A position is as fresh as the last game
 * in which it went wrong. A game that isn't here counts as older than all of them.
 *
 * `gameIds` are the player's games, newest first, also the ones without a mistake.
 */
export function freshness(
  mistakes: readonly Pick<Mistake, 'gameId' | 'positionKey'>[],
  gameIds: readonly string[],
): (positionKey: string) => number {
  const gamesSince = new Map(gameIds.map((id, i) => [id, i]));
  const last = new Map<string, number>();
  for (const m of mistakes) {
    const since = gamesSince.get(m.gameId) ?? gameIds.length;
    last.set(m.positionKey, Math.min(since, last.get(m.positionKey) ?? since));
  }
  return (key) => 0.5 ** ((last.get(key) ?? gameIds.length) / FADE_GAMES);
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

/**
 * Shuffled order, weighted by severity, with no two puzzles from the same game
 * within `gap` puzzles of each other.
 *
 * Step by step:
 * 1. Look at the puzzles not yet placed.
 * 2. Keep those whose game is not among the last `gap` games placed.
 * 3. Look ahead: a game with k puzzles left needs at least (k - 1) * (gap + 1) + 1 more
 *    slots to keep its gap. When some games get close to that limit, place the one
 *    with the most puzzles left first.
 *    Without this, pure random picks can leave several puzzles of one game for the
 *    very end, where they would have to sit next to each other.
 * 4. Pick one at random, with chance proportional to its weight (a 40-point blunder is
 *    twice as likely to come next as a 20-point mistake).
 * 5. If no puzzle passes step 2 (a few games with many puzzles each), take one from
 *    the game that was placed longest ago, so the gap is as big as it can be.
 */
export function shuffledOrder<T extends Pick<Puzzle, 'gameId' | 'weight'>>(
  puzzles: T[],
  rng: Rng,
  gap = 10,
): T[] {
  const left = [...puzzles];
  const out: T[] = [];
  // Kept up to date as puzzles are picked, so each step is one pass over `left`
  // (the first version recounted inside the loop and took minutes for 3,000 puzzles).
  const leftInGame = new Map<string, number>();
  for (const p of left) leftInGame.set(p.gameId, (leftInGame.get(p.gameId) ?? 0) + 1);
  const lastSeen = new Map<string, number>();
  const need = (p: T) => (leftInGame.get(p.gameId)! - 1) * (gap + 1) + 1;
  while (left.length) {
    const recent = new Set(out.slice(-gap).map((p) => p.gameId));
    let pool = left.filter((p) => !recent.has(p.gameId));
    const tight = pool.filter((p) => need(p) + (gap + 1) >= left.length);
    if (tight.length) {
      let most = 0;
      for (const p of tight) most = Math.max(most, need(p));
      pool = tight.filter((p) => need(p) === most);
    }
    if (!pool.length) {
      // Every remaining game is recent. Pick from the one used furthest back.
      const seen = (g: string) => lastSeen.get(g) ?? -1;
      let oldest = Infinity;
      for (const p of left) oldest = Math.min(oldest, seen(p.gameId));
      pool = left.filter((p) => seen(p.gameId) === oldest);
    }
    const pick = weightedPick(pool, rng);
    lastSeen.set(pick.gameId, out.length);
    out.push(pick);
    leftInGame.set(pick.gameId, leftInGame.get(pick.gameId)! - 1);
    left.splice(left.indexOf(pick), 1);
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
  gap = 10,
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

/**
 * A random sample of n items, heavier ones more likely (Efraimidis and Spirakis: each item
 * gets the key u^(1/weight) and the n largest keys win; here its logarithm, which stays exact
 * for tiny weights). One pass and a sort, so it's fast for any size. Used to cut a big backlog
 * of new puzzles down to one session.
 */
export function sampleWeighted<T extends { weight: number }>(items: T[], n: number, rng: Rng): T[] {
  if (items.length <= n) return [...items];
  return items
    .map((item) => ({ item, key: Math.log(rng()) / item.weight }))
    .sort((a, b) => b.key - a.key)
    .slice(0, n)
    .map((x) => x.item);
}

function weightedPick<T extends { weight: number }>(items: T[], rng: Rng): T {
  const total = items.reduce((s, p) => s + p.weight, 0);
  let r = rng() * total;
  for (const p of items) {
    r -= p.weight;
    if (r <= 0) return p;
  }
  return items[items.length - 1]!;
}

/**
 * Grouped order: all puzzles of one game together, in move order. Games with the
 * most total damage come first, so the worst games get reviewed first.
 */
export function groupedByGame<T extends Pick<Puzzle, 'gameId' | 'weight' | 'ply'>>(
  puzzles: T[],
): T[] {
  const games = new Map<string, T[]>();
  for (const p of puzzles) games.set(p.gameId, [...(games.get(p.gameId) ?? []), p]);
  const total = (list: T[]) => list.reduce((s, p) => s + p.weight, 0);
  return [...games.values()]
    .sort((a, b) => total(b) - total(a))
    .flatMap((list) => [...list].sort((a, b) => a.ply - b.ply));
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
