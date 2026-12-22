import { describe, expect, it } from 'vitest';
import {
  countWaiting,
  describeWaiting,
  duePuzzles,
  MIN_EASE,
  newReviewState,
  puzzleStage,
  RETIRE_AFTER,
  review,
} from '../src/scheduler';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 1);

describe('review', () => {
  it('a new puzzle is due right away', () => {
    expect(newReviewState('p', T0).dueAt).toBe(T0);
  });

  it('solving moves the next review to 1 day, then 3 days, then interval x ease', () => {
    let s = newReviewState('p', T0);
    s = review(s, true, T0);
    expect(s.intervalDays).toBe(1);
    expect(s.dueAt).toBe(T0 + DAY);
    s = review(s, true, s.dueAt);
    expect(s.intervalDays).toBe(3);
    const ease = s.ease;
    s = review(s, true, s.dueAt);
    expect(s.intervalDays).toBe(Math.round(3 * ease));
  });

  it('failing resets the streak, brings it back in 10 minutes, and lowers ease', () => {
    let s = review(newReviewState('p', T0), true, T0);
    const easeBefore = s.ease;
    s = review(s, false, T0 + DAY);
    expect(s.successStreak).toBe(0);
    expect(s.dueAt).toBe(T0 + DAY + 10 * 60_000);
    expect(s.ease).toBeLessThan(easeBefore);
  });

  it('ease never drops below the minimum', () => {
    let s = newReviewState('p', T0);
    for (let i = 0; i < 20; i++) s = review(s, false, T0);
    expect(s.ease).toBe(MIN_EASE);
  });

  it(`retires after ${RETIRE_AFTER} solves in a row`, () => {
    let s = newReviewState('p', T0);
    for (let i = 0; i < RETIRE_AFTER - 1; i++) s = review(s, true, s.dueAt);
    expect(s.retired).toBe(false);
    s = review(s, true, s.dueAt);
    expect(s.retired).toBe(true);
  });

  it('a failure in between restarts the count to retirement', () => {
    let s = newReviewState('p', T0);
    s = review(s, true, T0);
    s = review(s, true, T0);
    s = review(s, false, T0);
    s = review(s, true, T0);
    expect(s.successStreak).toBe(1);
    expect(s.retired).toBe(false);
  });
});

describe('duePuzzles', () => {
  it('returns due, non-retired puzzles, most overdue first', () => {
    const states = [
      { ...newReviewState('late', T0 + 5), dueAt: T0 + 5 },
      { ...newReviewState('early', T0), dueAt: T0 - 100 },
      { ...newReviewState('future', T0), dueAt: T0 + DAY },
      { ...newReviewState('done', T0), retired: true },
    ];
    expect(duePuzzles(states, T0 + 10).map((s) => s.puzzleId)).toEqual(['early', 'late']);
  });
});

describe('puzzleStage and countWaiting (D-081)', () => {
  const now = T0 + DAY;
  const due = { ...newReviewState('due', T0), dueAt: now };
  const early = { ...newReviewState('early', T0), dueAt: now + 1 };
  const retired = { ...newReviewState('retired', T0), dueAt: T0, retired: true };

  it('tells new, due, early and retired apart', () => {
    expect(puzzleStage(undefined, now)).toBe('new');
    expect(puzzleStage(due, now)).toBe('due');
    expect(puzzleStage(early, now)).toBe('early');
    expect(puzzleStage(retired, now)).toBe('retired');
  });

  it('counts reviews and new puzzles separately', () => {
    const reviews = new Map([due, early, retired].map((r) => [r.puzzleId, r]));
    const ids = ['due', 'early', 'retired', 'a', 'b'];
    expect(countWaiting(ids, reviews, now)).toEqual({ due: 1, fresh: 2 });
  });

  it('describes them in words', () => {
    expect(describeWaiting({ due: 1, fresh: 2 })).toBe('1 review due and 2 new puzzles');
    expect(describeWaiting({ due: 3, fresh: 0 })).toBe('3 reviews due');
    expect(describeWaiting({ due: 0, fresh: 1 })).toBe('1 new puzzle');
    expect(describeWaiting({ due: 0, fresh: 0 })).toBe('nothing waiting');
  });
});
