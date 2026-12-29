import {
  DEFAULT_DAILY_GOAL,
  maxPuzzleMoves,
  onePerPosition,
  progressOf,
  puzzleStage,
  type Progress,
  type PuzzleInfo,
} from '@movetrace/core';
import { db, type StoredMistake } from '../data/db';
import { scopedMistakes } from '../data/scope';
import { queueSync } from '../account/sync';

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
  const [attempts, retired, gamesAnalyzed, goal] = await Promise.all([
    db.attempts.toArray(),
    db.reviews.filter((r) => r.retired).count(),
    db.analyses.count(),
    dailyGoal(),
  ]);
  // Only old attempts that didn't record their puzzle need it looked up (D-074). Reading a
  // puzzle's length replays its line, so doing that for every mistake froze each page for
  // three seconds with 2,600 mistakes (D-193).
  const bare = attempts.filter((a) => a.kind === undefined || a.length === undefined);
  const mistakes = await db.mistakes.bulkGet([...new Set(bare.map((a) => a.puzzleId))]);
  const info = new Map(mistakes.flatMap((m) => (m ? [[m.id, infoOf(m)] as const] : [])));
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

/** Where the player's own mistakes stand, one per position like in the puzzle queue. */
export interface Learned {
  /** Solved often enough in a row, so they don't come back. */
  learned: number;
  /** Tried, and still on the schedule. */
  learning: number;
  /** Never tried. */
  waiting: number;
}

export async function loadLearned(): Promise<Learned> {
  const [mistakes, reviews] = await Promise.all([scopedMistakes(), db.reviews.toArray()]);
  const reviewed = new Map(reviews.map((r) => [r.puzzleId, r]));
  const out: Learned = { learned: 0, learning: 0, waiting: 0 };
  for (const m of onePerPosition(mistakes, reviewed)) {
    const stage = puzzleStage(reviewed.get(m.id), 0);
    if (stage === 'retired') out.learned++;
    else if (stage === 'new') out.waiting++;
    else out.learning++;
  }
  return out;
}
