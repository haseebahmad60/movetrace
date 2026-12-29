import { db } from '../data/db';

/*
 * Skipped puzzles (D-220). A skip isn't an attempt, so it leaves the schedule alone, but the
 * puzzle shouldn't be the first one again a minute later. Its own small file, because the
 * home page needs it and must not load the engine for that.
 */

const KEY = 'skippedPuzzles';
/** A puzzle just practiced or skipped stays away this long, while others are left. */
export const REST_MS = 24 * 60 * 60 * 1000;

/** When each puzzle was skipped, without the skips that are over. */
async function recentSkips(now: number): Promise<[string, number][]> {
  const saved = ((await db.settings.get(KEY))?.value ?? {}) as Record<string, number>;
  return Object.entries(saved).filter(([, at]) => at > now - REST_MS);
}

/** Puzzles skipped within the last day. Kept in this browser only. */
export async function skippedPuzzles(now = Date.now()): Promise<Set<string>> {
  return new Set((await recentSkips(now)).map(([id]) => id));
}

export async function skipPuzzle(id: string, now = Date.now()): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const value = { ...Object.fromEntries(await recentSkips(now)), [id]: now };
    await db.settings.put({ key: KEY, value });
  });
}
