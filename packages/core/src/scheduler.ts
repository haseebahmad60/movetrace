/**
 * Spaced repetition for puzzles, a simplified SM-2 (the algorithm behind Anki).
 *
 * Each puzzle has a review state. After every attempt:
 * - Solved: the streak grows and the next review moves further away:
 *   1 day, then 3 days, then the previous interval times `ease`.
 *   `ease` grows a little, so puzzles you always solve spread out faster.
 * - Failed: the streak resets, the puzzle comes back in 10 minutes,
 *   and `ease` shrinks, so it spreads out more slowly next time.
 * - After RETIRE_AFTER solves in a row, the puzzle retires. You've learned it.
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
const RETRY_DELAY = 10 * 60 * 1000;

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
  if (!solved) {
    return {
      ...state,
      successStreak: 0,
      intervalDays: 0,
      ease: Math.max(MIN_EASE, round2(state.ease - 0.2)),
      dueAt: now + RETRY_DELAY,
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

/** Puzzles to show now: not retired and due. Most overdue first. */
export function duePuzzles(states: ReviewState[], now: number): ReviewState[] {
  return states.filter((s) => !s.retired && s.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt);
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
