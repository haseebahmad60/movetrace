import { describe, expect, it } from 'vitest';
import { duePuzzles, newReviewState, review, RETIRE_AFTER, MIN_EASE } from '../src/scheduler';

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
