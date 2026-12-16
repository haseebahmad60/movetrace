import {
  DEFAULT_DAILY_GOAL,
  attemptXp,
  progressOf,
  puzzleLength,
  type Progress,
  type PuzzleInfo,
} from '@movetrace/core';
import { db } from './db';
import { queueSync } from './sync';

export async function dailyGoal(): Promise<number> {
  const row = await db.settings.get('dailyGoal');
  return typeof row?.value === 'number' ? row.value : DEFAULT_DAILY_GOAL;
}

/** Saves the goal and queues it for sync, so it follows the user to other devices. */
export async function setDailyGoal(goal: number) {
  await db.transaction('rw', db.settings, db.syncQueue, async () => {
    await db.settings.put({ key: 'dailyGoal', value: goal });
    await queueSync('settings', { dailyGoal: goal });
  });
}

/** Kind and line length of a puzzle, from its mistake. */
export async function puzzleInfo(puzzleId: string): Promise<PuzzleInfo | undefined> {
  const m = await db.mistakes.get(puzzleId);
  return m && { kind: m.kind, moves: puzzleLength(m.winBefore) };
}

/**
 * XP, level, streak, today's goal and achievements, computed from the local data
 * (decision D-029). Used with useLiveQuery, so the header and the Progress page update
 * by themselves whenever an attempt is saved.
 */
export async function loadProgress(now = Date.now()): Promise<Progress> {
  const [attempts, mistakes, retired, gamesAnalyzed, goal] = await Promise.all([
    db.attempts.toArray(),
    db.mistakes.toArray(),
    db.reviews.filter((r) => r.retired).count(),
    db.analyses.count(),
    dailyGoal(),
  ]);
  const info = new Map(
    mistakes.map((m) => [m.id, { kind: m.kind, moves: puzzleLength(m.winBefore) }]),
  );
  return progressOf({
    attempts,
    puzzleInfo: (id) => info.get(id),
    retired,
    gamesAnalyzed,
    goal,
    now,
    offsetMinutes: new Date(now).getTimezoneOffset(),
  });
}

/** XP an attempt that is about to be saved will earn. */
export async function xpFor(puzzleId: string, solved: boolean): Promise<number> {
  const [info, earlier] = await Promise.all([
    puzzleInfo(puzzleId),
    db.attempts.where('puzzleId').equals(puzzleId).count(),
  ]);
  return attemptXp(solved, info ?? { kind: 'mistake', moves: 1 }, earlier === 0);
}
