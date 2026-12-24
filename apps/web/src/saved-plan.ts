import { db } from './db';
import { loadDrills } from './drills';
import { release } from './errors';
import type { Plan } from './plan';
import { scopeAccount } from './scope';
import { skippedPuzzles } from './skips';

/*
 * The last training priority (D-323). Working it out reads every game, so the home page shows
 * the saved one at once, if nothing it depends on changed. It is still worked out again on
 * every visit, so a change this file doesn't see is corrected some seconds later.
 */

const KEY = 'savedPlan';

interface SavedPlan {
  stamp: string;
  plan: Plan | null;
}

/** Says cheaply what the plan was made from: how much there is of everything, and the day. */
export async function homeStamp(now = Date.now()): Promise<string> {
  const [games, analyses, mistakes, lastAttempt, drills, skipped] = await Promise.all([
    db.games.count(),
    db.analyses.count(),
    db.mistakes.count(),
    db.attempts.orderBy(':id').lastKey(),
    loadDrills(),
    skippedPuzzles(now),
  ]);
  const lastDrill = Math.max(0, ...Object.values(drills).map((d) => d.lastAt));
  const day = new Date(now).toDateString();
  return JSON.stringify([
    // Another version of the app may save plans in another form.
    release(),
    scopeAccount(),
    day,
    games,
    analyses,
    mistakes,
    lastAttempt ?? null,
    lastDrill,
    skipped.size,
  ]);
}

export async function savePlan(stamp: string, plan: Plan | null): Promise<void> {
  await db.settings.put({ key: KEY, value: { stamp, plan } satisfies SavedPlan });
}

/** The saved plan, or undefined when there is none or something changed since. */
export async function savedPlan(now = Date.now()): Promise<Plan | null | undefined> {
  const saved = (await db.settings.get(KEY))?.value as SavedPlan | undefined;
  return saved && saved.stamp === (await homeStamp(now)) ? saved.plan : undefined;
}
