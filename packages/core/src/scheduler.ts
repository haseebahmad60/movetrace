import { isClearPuzzle } from './good-moves';
import { boardSquares, NEAR_SQUARES, squaresApart } from './same-mistake';
/**
 * Spaced repetition for puzzles, a simplified SM-2 (the algorithm behind Anki).
 *
 * Each puzzle has a review state. After every attempt:
 * - Solved: the streak grows and the next review moves further away:
 *   1 day, then 3 days, then the previous interval times `ease`.
 *   `ease` grows a little, so puzzles you always solve spread out faster.
 * - Failed: the streak resets, the puzzle comes back in 1 day (D-220),
 *   and `ease` shrinks, so it spreads out more slowly next time.
 * - After RETIRE_AFTER solves in a row, the puzzle retires. You've learned it.
 * - Solved before its review date (extra practice on a weak spot): nothing changes. A
 *   solve minutes after the last one shows you still remember it, not that you learned it,
 *   so it can't move the puzzle toward retirement (D-082). A miss always counts.
 */
export interface ReviewState {
  puzzleId: string;
  dueAt: number;
  intervalDays: number;
  ease: number;
  successStreak: number;
  retired: boolean;
}

export const RETIRE_AFTER = 4;
export const START_EASE = 2.5;
export const MIN_EASE = 1.3;
export const MAX_EASE = 3;
const DAY = 24 * 60 * 60 * 1000;

export function newReviewState(puzzleId: string, now: number): ReviewState {
  return {
    puzzleId,
    dueAt: now,
    intervalDays: 0,
    ease: START_EASE,
    successStreak: 0,
    retired: false,
  };
}

export function review(state: ReviewState, solved: boolean, now: number): ReviewState {
  // The same object comes back, so the caller can tell that nothing changed.
  if (solved && now < state.dueAt) return state;

  if (!solved) {
    return {
      ...state,
      successStreak: 0,
      intervalDays: 0,
      ease: Math.max(MIN_EASE, round2(state.ease - 0.2)),
      dueAt: now + DAY,
      retired: false,
    };
  }

  const streak = state.successStreak + 1;
  let interval: number;
  if (streak === 1) interval = 1;
  else if (streak === 2) interval = 3;
  else interval = Math.round(state.intervalDays * state.ease);

  return {
    ...state,
    successStreak: streak,
    intervalDays: interval,
    ease: Math.min(MAX_EASE, round2(state.ease + 0.1)),
    dueAt: now + interval * DAY,
    retired: streak >= RETIRE_AFTER,
  };
}

/**
 * One schedule from two that grew apart, because the puzzle was practiced on two devices
 * before they synced (D-261). The more careful one wins: not retired before retired, then
 * the shorter streak, then the earlier date. Seeing a puzzle once too often costs a
 * minute; a puzzle retired by mistake never comes back. The order of the two doesn't
 * matter, and no device clock decides which one is "newer".
 */
export function mergeReviews<T extends ReviewState>(a: T, b: T): T {
  const order =
    Number(a.retired) - Number(b.retired) ||
    a.successStreak - b.successStreak ||
    a.dueAt - b.dueAt ||
    a.intervalDays - b.intervalDays ||
    a.ease - b.ease;
  return order <= 0 ? a : b;
}

/**
 * Where a puzzle stands on its schedule (D-081):
 * - new: never tried,
 * - due: tried before, and its review date has come,
 * - early: tried before, and not due yet,
 * - retired: solved RETIRE_AFTER times in a row.
 */
export type PuzzleStage = 'new' | 'due' | 'early' | 'retired';

export function puzzleStage(
  state: Pick<ReviewState, 'retired' | 'dueAt'> | undefined,
  now: number,
): PuzzleStage {
  if (!state) return 'new';
  if (state.retired) return 'retired';
  return state.dueAt <= now ? 'due' : 'early';
}

/**
 * One puzzle per position (D-220). The same mistake made in two games gives two puzzles
 * with the same board, and to the player that is the same puzzle twice. Of each group this
 * keeps the one already practiced (the furthest along, if several), so its schedule counts
 * for all of them; else the one from the newest game (D-653), else the one that cost the most.
 *
 * A mistake where many moves are right is no puzzle (D-550), unless `unclearToo`. One already
 * retired stays: the player has learned it.
 */
export function onePerPosition<
  T extends { id: string; gameId?: string; positionKey: string; drop: number; goodMoves?: number },
>(
  mistakes: readonly T[],
  reviews: ReadonlyMap<string, Pick<ReviewState, 'retired' | 'dueAt'>>,
  unclearToo = false,
  since: (gameId: string) => number = () => 0,
): T[] {
  /** Above 0 when `a` is the better one of two that were never tried. */
  const better = (a: T, b: T) => since(b.gameId ?? '') - since(a.gameId ?? '') || a.drop - b.drop;
  const progress = (m: T) => {
    const r = reviews.get(m.id);
    return !r ? -1 : r.retired ? Infinity : r.dueAt;
  };
  const kept = new Map<string, T>();
  for (const m of mistakes) {
    if (!unclearToo && !isClearPuzzle(m) && !reviews.get(m.id)?.retired) continue;
    const other = kept.get(m.positionKey);
    const further = other && progress(m) - progress(other);
    // Infinity - Infinity is NaN: both retired, so the first one stays.
    if (!other || further! > 0 || (further === 0 && better(m, other) > 0))
      kept.set(m.positionKey, m);
  }
  return [...kept.values()];
}

/** What is needed to see that two puzzles look the same. */
type Looks = { id: string; gameId: string; fenBefore: string; bestUci: string };

/**
 * The puzzles of a player, each once (D-654): one per position (D-220), and of several that ask
 * for the same move on nearly the same board only one. They have different positions in the
 * database, but the player solves the same puzzle again. One that was tried always stays, and
 * keeps new ones like it away. Of the new ones the most recent stays; `since` says how old a
 * game is (gamesSince).
 */
export function distinctPuzzles<
  T extends Looks & { positionKey: string; drop: number; goodMoves?: number },
>(
  mistakes: readonly T[],
  reviews: ReadonlyMap<string, Pick<ReviewState, 'retired' | 'dueAt'>>,
  since: (gameId: string) => number = () => 0,
  unclearToo = false,
): T[] {
  const newest = [...mistakes].sort((a, b) => since(a.gameId) - since(b.gameId));
  const puzzles = onePerPosition(newest, reviews, unclearToo, since);
  const order = [
    ...puzzles.filter((m) => reviews.has(m.id)),
    ...puzzles.filter((m) => !reviews.has(m.id)),
  ];
  const boards = new Map<string, string[]>();
  return order.filter((m) => {
    const asks = `${m.fenBefore.split(' ', 2)[1]} ${m.bestUci}`;
    const seen = boards.get(asks) ?? [];
    boards.set(asks, seen);
    const board = boardSquares(m.fenBefore);
    if (!reviews.has(m.id) && seen.some((b) => squaresApart(b, board, NEAR_SQUARES) !== null))
      return false;
    seen.push(board);
    return true;
  });
}

/** Puzzles waiting now: reviews whose date has come, and puzzles never tried. */
export interface Waiting {
  due: number;
  fresh: number;
}

export function countWaiting(
  puzzleIds: readonly string[],
  reviews: ReadonlyMap<string, Pick<ReviewState, 'retired' | 'dueAt'>>,
  now: number,
): Waiting {
  const out: Waiting = { due: 0, fresh: 0 };
  for (const id of puzzleIds) {
    const stage = puzzleStage(reviews.get(id), now);
    if (stage === 'due') out.due++;
    else if (stage === 'new') out.fresh++;
  }
  return out;
}

/** "3 reviews due and 12 new puzzles", leaving out whichever is zero. */
export function describeWaiting({ due, fresh }: Waiting): string {
  const parts: string[] = [];
  if (due) parts.push(`${due} ${due === 1 ? 'review' : 'reviews'} due`);
  if (fresh) parts.push(`${fresh} new ${fresh === 1 ? 'puzzle' : 'puzzles'}`);
  return parts.join(' and ') || 'nothing waiting';
}

/** Puzzles to show now: not retired and due. Most overdue first. */
export function duePuzzles(states: ReviewState[], now: number): ReviewState[] {
  return states.filter((s) => !s.retired && s.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt);
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
