import { db } from '../data/db';
import { loadDrills, resting } from '../dejavu/drills';
import { release } from '../errors';
import { isWeakness, loadPractice, type Plan } from './plan';
import { scopeAccount } from '../data/scope';
import { skippedPuzzles } from '../puzzles/skips';

/*
 * The last training priority (D-323). Working it out reads every game, so the home page shows
 * the saved one at once. It is still worked out again on every visit, so what new games or
 * this file don't see is corrected some seconds later.
 */

const KEY = 'savedPlan';

interface SavedPlan {
  /** Another version of the app may save plans in another form. */
  release: string;
  /** What the plan was made from (homeStamp). */
  stamp: string;
  plan: Plan | null;
}
/** One for each account, so switching between two accounts doesn't lose both (D-471). */
type Saved = Record<string, SavedPlan>;

/** Says cheaply what a plan is made from: how much there is of everything, and the day. */
export async function homeStamp(now = Date.now()): Promise<string> {
  const [games, analyses, repeats, mistakes, lastAttempt, drills, skipped] = await Promise.all([
    db.games.count(),
    db.analyses.count(),
    db.positionEvals.count(),
    db.mistakes.count(),
    db.attempts.orderBy(':id').lastKey(),
    loadDrills(),
    skippedPuzzles(now),
  ]);
  const lastDrill = Math.max(0, ...Object.values(drills).map((d) => d.lastAt));
  const day = new Date(now).toDateString();
  return JSON.stringify([
    day,
    games,
    analyses,
    repeats,
    mistakes,
    lastAttempt ?? null,
    lastDrill,
    skipped.size,
  ]);
}

export async function savePlan(stamp: string, plan: Plan | null): Promise<void> {
  const account = scopeAccount();
  await db.transaction('rw', db.settings, async () => {
    const saved = ((await db.settings.get(KEY))?.value ?? {}) as Saved;
    const usable = Object.entries(saved).filter(([, x]) => x?.release === release());
    const mine: SavedPlan = { release: release(), stamp, plan };
    await db.settings.put({ key: KEY, value: { ...Object.fromEntries(usable), [account]: mine } });
  });
}

/**
 * The saved plan of the chosen account: null when nothing stood out, undefined when there is
 * none to show. Solving a puzzle or importing a game doesn't make it wrong, so it stays, with
 * the practice since then counted in (D-471). A finished drill does.
 */
export async function savedPlan(now = Date.now()): Promise<Plan | null | undefined> {
  const all = (await db.settings.get(KEY))?.value as Saved | undefined;
  const saved = all?.[scopeAccount()];
  if (!saved || saved.release !== release()) return undefined;
  const { stamp, plan } = saved;
  if (stamp === (await homeStamp(now))) return plan;
  // Then something was missing, and it may be there now.
  if (!plan) return undefined;
  if (!isWeakness(plan)) return resting(await loadDrills(), plan.priority.spot) ? undefined : plan;
  const practice = await loadPractice(plan.priority.insight.filter, now);
  return practice ? { ...plan, ...practice } : undefined;
}
