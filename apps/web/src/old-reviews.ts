import { db } from './db';

const DONE = 'oldReviewsCounted';

/**
 * Games reviewed before a review counted as an analysis get their accuracy, mistakes and
 * puzzles too (D-430). Done once, when the app opens. The review code only loads if needed.
 */
export async function countOldReviews(): Promise<void> {
  if ((await db.settings.get(DONE))?.value === true) return;
  const analyzed = new Set(await db.analyses.toCollection().primaryKeys());
  const reviewed = await db.gameReviews.toCollection().primaryKeys();
  const waiting = reviewed.filter((id) => !analyzed.has(id));
  if (waiting.length) await (await import('./engine/review')).countSavedReviews(waiting);
  await db.settings.put({ key: DONE, value: true });
}
