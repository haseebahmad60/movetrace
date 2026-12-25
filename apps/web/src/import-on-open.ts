import { db } from './db';
import { analysisDone, BATCH, startAnalysis } from './engine/run';
import { reportError } from './errors';
import { clearImportResult, startImportNewest } from './import-run';
import { ownAccounts } from './importer';
import { latestImport } from './latest-import';
import { pref } from './prefs';

/** Chess.com is asked at most this often, however often the app is opened. */
export const ASK_AGAIN_MS = 60 * 60_000;

/**
 * Looks for new games now, and when the player comes back to a tab that was left open for an
 * hour. Phones keep tabs for days, so there coming back is what opening the app is (D-527).
 */
export function watchOpening() {
  let opened = 0;
  const open = () => {
    if (Date.now() - opened < ASK_AGAIN_MS) return;
    opened = Date.now();
    importOnOpen().catch((err: unknown) => reportError(err, 'Import when the app opens'));
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') open();
  });
  open();
}

/**
 * Runs in one tab only. Another one that asks meanwhile leaves the work alone. A browser
 * without locks does nothing by itself.
 */
async function inOneTab(name: string, work: () => Promise<void>): Promise<void> {
  await navigator.locks?.request(name, { ifAvailable: true }, async (lock) => {
    if (lock) await work();
  });
}

/**
 * Gets the games played since the last import when the app opens, and analyzes them, if the
 * player chose that (D-346, D-527). Only accounts that were imported here before: the first
 * import of an account can be thousands of games, so that one stays a click.
 */
export async function importOnOpen(): Promise<void> {
  const choice = pref('onOpen');
  if (choice === 'nothing') return;
  await inOneTab('movetrace-import-on-open', async () => {
    const names: string[] = [];
    for (const { username, lastImportedAt } of await ownAccounts())
      if (
        navigator.onLine !== false &&
        lastImportedAt !== null &&
        Date.now() - lastImportedAt >= ASK_AGAIN_MS &&
        (await db.games.where('account').equals(username).count())
      )
        names.push(username);
    const added = await startImportNewest(names);
    // "No new games" is no news when nobody asked.
    if (added === 0) clearImportResult();
    if (choice === 'analyze') await analyzeNewGames();
  });
}

/**
 * Analyzes the games that the last import added: the newest BATCH, without the ones already
 * done. So a tab that was closed too early goes on at the next visit, and a first import of
 * thousands of games doesn't keep the computer busy for hours.
 */
export async function analyzeNewGames(): Promise<void> {
  await inOneTab('movetrace-analyze-new', async () => {
    const added = new Set((await latestImport())?.ids);
    if (!added.size) return;
    // Only the ids, because the index knows their order without reading a game.
    const byDate = await db.games.orderBy('playedAt').reverse().primaryKeys();
    const newest = byDate.filter((id) => added.has(id)).slice(0, BATCH);
    const done = new Set(await db.analyses.where('gameId').anyOf(newest).primaryKeys());
    const games = await db.games.bulkGet(newest.filter((id) => !done.has(id)));
    startAnalysis(games.filter((g) => g !== undefined));
    await analysisDone();
  });
}
