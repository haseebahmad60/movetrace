import { beforeEach, describe, expect, it } from 'vitest';
import { db, type StoredMistake } from '../src/db';
import type { Plan } from '../src/plan';
import { homeStamp, savedPlan, savePlan } from '../src/saved-plan';
import { skipPuzzle } from '../src/skips';

const NOW = new Date(2026, 5, 20, 12).getTime();
const PLAN = { priority: { kind: 'repeat' } } as unknown as Plan;
const attempt = { puzzleId: 'chesscom:1:6', solved: true, secondsTaken: 5, attemptedAt: NOW };

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('the saved training priority (D-323)', () => {
  it('is there on the next visit, also when it says that nothing stands out', async () => {
    expect(await savedPlan(NOW)).toBeUndefined();
    await savePlan(await homeStamp(NOW), PLAN);
    expect(await savedPlan(NOW + 3_600_000)).toEqual(PLAN);
    await savePlan(await homeStamp(NOW), null);
    expect(await savedPlan(NOW)).toBeNull();
  });

  it.each([
    ['a mistake was added', () => db.mistakes.add({ id: 'chesscom:1:6' } as StoredMistake)],
    ['a puzzle was tried', () => db.attempts.add(attempt)],
    ['a puzzle was skipped', () => skipPuzzle('chesscom:1:6', NOW)],
    [
      'a drill was done',
      () => db.settings.put({ key: 'drills', value: { 'white|x': { lastAt: NOW } } }),
    ],
  ])('is not used when %s since', async (_, change) => {
    await savePlan(await homeStamp(NOW), PLAN);
    await change();
    expect(await savedPlan(NOW)).toBeUndefined();
  });

  it('is not used on another day: "today" counts from midnight', async () => {
    await savePlan(await homeStamp(NOW), PLAN);
    expect(await savedPlan(NOW + 86_400_000)).toBeUndefined();
  });
});
