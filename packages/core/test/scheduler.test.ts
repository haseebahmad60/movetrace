import { describe, expect, it } from 'vitest';
import {
  countWaiting,
  describeWaiting,
  duePuzzles,
  mergeReviews,
  MIN_EASE,
  newReviewState,
  distinctPuzzles,
  onePerPosition,
  puzzleStage,
  RETIRE_AFTER,
  review,
  type ReviewState,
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

  it('failing resets the streak, brings it back in 1 day, and lowers ease', () => {
    let s = review(newReviewState('p', T0), true, T0);
    const easeBefore = s.ease;
    s = review(s, false, T0 + DAY);
    expect(s.successStreak).toBe(0);
    expect(s.dueAt).toBe(T0 + 2 * DAY);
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
    s = review(s, true, s.dueAt);
    s = review(s, true, s.dueAt);
    s = review(s, false, s.dueAt);
    s = review(s, true, s.dueAt);
    expect(s.successStreak).toBe(1);
    expect(s.retired).toBe(false);
  });
});

describe('practice before the review date (D-082)', () => {
  it('four solves within four minutes count once, and do not retire the puzzle', () => {
    let s = newReviewState('p', T0);
    for (let i = 0; i < 4; i++) s = review(s, true, T0 + i * 60_000);
    expect(s.successStreak).toBe(1);
    expect(s.retired).toBe(false);
    expect(s.dueAt).toBe(T0 + DAY);
  });

  it('an early solve returns the same state; on the exact due time it counts', () => {
    const s = review(newReviewState('p', T0), true, T0);
    expect(review(s, true, s.dueAt - 1)).toBe(s);
    expect(review(s, true, s.dueAt).successStreak).toBe(2);
  });

  it('an early miss still resets the puzzle, also a retired one', () => {
    const s = review(newReviewState('p', T0), true, T0);
    expect(review(s, false, T0 + 1000)).toMatchObject({ successStreak: 0, intervalDays: 0 });
    const retired = { ...s, retired: true, successStreak: RETIRE_AFTER };
    expect(review(retired, true, T0 + 1000)).toBe(retired);
    expect(review(retired, false, T0 + 1000).retired).toBe(false);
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

describe('onePerPosition (D-220)', () => {
  const at = (id: string, positionKey: string, drop: number) => ({ id, positionKey, drop });
  const state = (id: string, over = {}) => [id, { ...newReviewState(id, T0), ...over }] as const;
  const list = [at('a', 'p', 20), at('b', 'p', 40), at('c', 'q', 10)];

  it('keeps the most expensive of the same position when none was tried', () => {
    expect(onePerPosition(list, new Map()).map((m) => m.id)).toEqual(['b', 'c']);
  });

  it('keeps the one already practiced, so its schedule counts for the others', () => {
    expect(onePerPosition(list, new Map([state('a')])).map((m) => m.id)).toEqual(['a', 'c']);
  });

  it('of several practiced ones, keeps the furthest along', () => {
    const later = new Map([state('a', { dueAt: T0 + DAY }), state('b')]);
    expect(onePerPosition(list, later)[0]!.id).toBe('a');
    const retired = new Map([state('a', { dueAt: T0 + DAY }), state('b', { retired: true })]);
    expect(onePerPosition(list, retired)[0]!.id).toBe('b');
  });
});

describe('distinctPuzzles (D-654)', () => {
  const board = (fen: string) => `${fen} w - - 0 1`;
  /** The same attack, with Black's rook pawn on a7 or a6, and a board that is clearly another. */
  const A7 = board('r1bq1rk1/ppp2ppp/2np1n2/2b1p1N1/2B1P3/2NP4/PPP2PPP/R1BQK2R');
  const A6 = board('r1bq1rk1/1pp2ppp/p1np1n2/2b1p1N1/2B1P3/2NP4/PPP2PPP/R1BQK2R');
  const OTHER = board('6k1/5ppp/8/8/8/8/5PPP/3RK3');
  const at = (gameId: string, fenBefore: string, bestUci = 'd1h5', drop = 30) => ({
    id: `${gameId}:1`,
    gameId,
    fenBefore,
    bestUci,
    positionKey: fenBefore.split(' ')[0]!,
    drop,
  });
  const since = (id: string) => ['new', 'mid', 'old'].indexOf(id);
  const ids = (list: { id: string }[]) => list.map((m) => m.id).sort();

  it('keeps one of nearly the same boards that ask for the same move: the newest', () => {
    const list = [at('old', A7, 'd1h5', 90), at('new', A6), at('mid', OTHER)];
    expect(ids(distinctPuzzles(list, new Map(), since))).toEqual(['mid:1', 'new:1']);
  });

  it('keeps both when the answer is another move', () => {
    const list = [at('old', A7), at('new', A6, 'g5f7')];
    expect(distinctPuzzles(list, new Map(), since)).toHaveLength(2);
  });

  it('a tried one stays, and keeps new ones like it away', () => {
    const list = [at('old', A7), at('new', A6)];
    const tried = new Map([['old:1', newReviewState('old:1', T0)]]);
    expect(ids(distinctPuzzles(list, tried, since))).toEqual(['old:1']);
  });

  it('of the same position in several games, the newest one stands for all', () => {
    const list = [at('old', A7, 'd1h5', 90), at('new', A7)];
    expect(ids(distinctPuzzles(list, new Map(), since))).toEqual(['new:1']);
  });
});

describe('mergeReviews (D-261)', () => {
  const state = (successStreak: number, more: Partial<ReviewState> = {}): ReviewState => ({
    puzzleId: 'p',
    dueAt: 1000,
    intervalDays: 1,
    ease: 2.5,
    successStreak,
    retired: false,
    ...more,
  });

  it('keeps the more careful state, in either order', () => {
    const pairs: [ReviewState, ReviewState][] = [
      [state(0), state(3)],
      [state(3), state(4, { retired: true })],
      [state(2, { dueAt: 500 }), state(2, { dueAt: 900 })],
      [state(2, { ease: 2.1 }), state(2, { ease: 2.4 })],
    ];
    for (const [careful, other] of pairs) {
      expect(mergeReviews(careful, other)).toEqual(careful);
      expect(mergeReviews(other, careful)).toEqual(careful);
    }
  });
});
