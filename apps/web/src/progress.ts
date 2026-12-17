import {
  DEFAULT_DAILY_GOAL,
  maxPuzzleMoves,
  progressOf,
  type Progress,
  type PuzzleInfo,
} from '@movetrace/core';
import { db, type StoredMistake } from './db';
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

/** Kind and line length of a puzzle, from its mistake (maxPuzzleMoves, the one length rule). */
export function infoOf(m: StoredMistake): PuzzleInfo {
  return { kind: m.kind, moves: maxPuzzleMoves(m) };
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
  const info = new Map(mistakes.map((m) => [m.id, infoOf(m)]));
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
