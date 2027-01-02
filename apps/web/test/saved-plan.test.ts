import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, type StoredMistake } from '../src/data/db';
import type { RepeatPlan, WeaknessPlan } from '../src/home/plan';
import { homeStamp, savedPlan, savePlan } from '../src/home/saved-plan';
import { forgetScopeAccount, setScopeAccount } from '../src/data/scope';
import { skipPuzzle } from '../src/puzzles/skips';

const NOW = new Date(2026, 5, 20, 12).getTime();
const DAY = 86_400_000;

const fork = (n: number, over: Partial<StoredMistake> = {}) =>
  ({
    id: `chesscom:${n}:6`,
    gameId: `chesscom:${n}`,
    ply: 6,
    positionKey: `p${n}`,
    fenBefore: `8/8 w ${n}`,
    bestUci: `a${n}b${n}`,
    motifs: ['fork'],
    drop: 20 + n,
    account: 'one',
    ...over,
  }) as StoredMistake;

const FORKS = {
  priority: { kind: 'weakness', insight: { id: 'fork', filter: { motif: 'fork' } } },
  first: fork(3),
  today: 0,
  tries: 0,
  since: null,
} as unknown as WeaknessPlan;

/** The same mistake in two games, the last one two days ago. */
const DRILL = {
  priority: {
    kind: 'repeat',
    spot: {
      key: 'white|x',
      positions: [{ key: 'white|x' }],
      visits: [{ playedAt: NOW - 9 * DAY }, { playedAt: NOW - 2 * DAY }],
    },
  },
} as unknown as RepeatPlan;

const attempt = (n: number, attemptedAt: number) => ({
  puzzleId: `chesscom:${n}:6`,
  solved: true,
  secondsTaken: 5,
  attemptedAt,
});

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.mistakes.bulkAdd([fork(1), fork(2), fork(3), fork(4, { motifs: ['pin'] })]);
});
afterEach(() => forgetScopeAccount());

describe('the saved training priority (D-323, D-471)', () => {
  it('is there on the next visit, also when it says that nothing stands out', async () => {
    expect(await savedPlan(NOW)).toBeUndefined();
    await savePlan(await homeStamp(NOW), FORKS);
    expect(await savedPlan(NOW + 3_600_000)).toEqual(FORKS);
    await savePlan(await homeStamp(NOW), null);
    expect(await savedPlan(NOW)).toBeNull();
  });

  it('counts what was practiced since, and starts with the next puzzle', async () => {
    await savePlan(await homeStamp(NOW), FORKS);
    await db.attempts.bulkAdd([attempt(3, NOW - DAY), attempt(3, NOW), attempt(4, NOW)]);
    await db.reviews.add({
      puzzleId: 'chesscom:3:6',
      dueAt: NOW + DAY,
      intervalDays: 1,
      ease: 2.5,
      successStreak: 1,
      retired: false,
    });
    expect(await savedPlan(NOW)).toEqual({ ...FORKS, first: fork(2), today: 1, tries: 2 });
    await skipPuzzle('chesscom:2:6', NOW);
    expect(await savedPlan(NOW)).toMatchObject({ first: fork(1) });
    // "Today" counts from midnight.
    expect(await savedPlan(NOW + DAY)).toMatchObject({ today: 0, tries: 2 });
  });

  it('keeps a drill until it is done', async () => {
    await savePlan(await homeStamp(NOW), DRILL);
    const drill = (value: object) =>
      db.settings.put({ key: 'drills', value: { 'white|x': { lastAt: NOW, ...value } } });
    await drill({});
    expect(await savedPlan(NOW)).toEqual(DRILL);
    await drill({ doneAt: NOW });
    expect(await savedPlan(NOW)).toBeUndefined();
  });

  it('is gone when nothing stood out before, or when its puzzles are gone', async () => {
    await savePlan(await homeStamp(NOW), null);
    await db.attempts.add(attempt(1, NOW));
    expect(await savedPlan(NOW)).toBeUndefined();
    await savePlan(await homeStamp(NOW), FORKS);
    await db.mistakes.where('id').noneOf(['chesscom:4:6']).delete();
    expect(await savedPlan(NOW)).toBeUndefined();
  });

  it('is kept for each account', async () => {
    setScopeAccount('one');
    await savePlan(await homeStamp(NOW), FORKS);
    setScopeAccount('two');
    expect(await savedPlan(NOW)).toBeUndefined();
    await savePlan(await homeStamp(NOW), DRILL);
    setScopeAccount('one');
    expect(await savedPlan(NOW)).toEqual(FORKS);
  });

  it('ignores a plan in the form of an older version', async () => {
    await db.settings.put({ key: 'savedPlan', value: { stamp: '[]', plan: FORKS } });
    expect(await savedPlan(NOW)).toBeUndefined();
    await savePlan(await homeStamp(NOW), FORKS);
    expect((await db.settings.get('savedPlan'))!.value).toEqual({
      '': { release: expect.any(String), stamp: expect.any(String), plan: FORKS },
    });
  });
});
