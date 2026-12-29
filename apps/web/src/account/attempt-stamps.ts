import { maxPuzzleMoves } from '@movetrace/core';
import { db, type PuzzleAttempt } from '../data/db';

/**
 * Stamps attempts that don't yet record their puzzle's kind and length with the puzzle as
 * it is now (D-074), and queues them for sync so the server keeps the stamp too. Call it
 * inside a transaction on attempts, mistakes and syncQueue: before a mistake is removed
 * or replaced, and after attempts arrive from a backup or the server.
 * Writes the queue rows itself (not through queueSync), so sync.ts can use it too.
 * Returns the stamped attempts' keys ("puzzleId@attemptedAt"), already queued.
 */
export async function stampAttempts(puzzleIds: Iterable<string>): Promise<Set<string>> {
  const ids = [...new Set(puzzleIds)];
  if (!ids.length) return new Set();
  const found = await db.mistakes.bulkGet(ids);
  const byId = new Map(found.filter((m) => m !== undefined).map((m) => [m.id, m]));
  if (!byId.size) return new Set();
  const stamped: PuzzleAttempt[] = [];
  await db.attempts
    .where('puzzleId')
    .anyOf([...byId.keys()])
    .modify((a) => {
      if (a.kind !== undefined && a.length !== undefined) return;
      const m = byId.get(a.puzzleId)!;
      a.kind ??= m.kind;
      a.length ??= maxPuzzleMoves(m);
      stamped.push({ ...a });
    });
  const now = Date.now();
  await db.syncQueue.bulkAdd(
    stamped.map(({ id: _id, ...a }) => ({ kind: 'attempt', payload: a, createdAt: now })),
  );
  return new Set(stamped.map((a) => `${a.puzzleId}@${a.attemptedAt}`));
}
