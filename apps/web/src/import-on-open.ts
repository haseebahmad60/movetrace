import { db } from './db';
import { startAnalysis } from './engine/run';
import { clearImportResult, startImportNewest } from './import-run';
import { ownAccounts } from './importer';
import { latestImport } from './latest-import';
import { pref } from './prefs';

/** Chess.com is asked at most this often, however often the app is opened. */
export const ASK_AGAIN_MS = 60 * 60_000;

/**
 * Gets the games played since the last import when the app opens, and analyzes them, if the
 * player chose that on Settings (D-346). Only accounts that were imported here before: the
 * first import of an account can be thousands of games, so that one stays a click.
 */
export async function importOnOpen(now = Date.now()): Promise<void> {
  const choice = pref('onOpen');
  if (choice === 'nothing' || navigator.onLine === false || !navigator.locks) return;
  // The first tab does it. Another one that opens meanwhile leaves it alone.
  await navigator.locks.request('movetrace-import-on-open', { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    const names: string[] = [];
    for (const { username, lastImportedAt } of await ownAccounts())
      if (
        lastImportedAt !== null &&
        now - lastImportedAt >= ASK_AGAIN_MS &&
        (await db.games.where('account').equals(username).count())
      )
        names.push(username);
    const added = await startImportNewest(names);
    // "No new games" is no news when nobody asked.
    if (added === 0) clearImportResult();
    if (!added || choice !== 'analyze') return;
    const games = await db.games.bulkGet((await latestImport())?.ids ?? []);
    startAnalysis(games.filter((g) => g !== undefined).sort((a, b) => b.playedAt - a.playedAt));
  });
}
