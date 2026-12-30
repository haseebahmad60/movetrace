import { importChessCom, plainId, PoliteFetcher, type Game, type TimeClass } from '@movetrace/core';
import { db, type Account } from '../data/db';
import { takeAnalyses } from '../account/analyses';
import { getSyncStatus, scheduleSync, withSyncLock } from '../account/sync';
import { reportError } from '../errors';

/** Loaded when needed: it can read chess moves, which the first page doesn't need (D-068). */
const saveGames = async (games: Game[]) => (await import('./game-views')).saveGames(games);

/** One fetcher for the whole app, so every import shares the same request queue. */
const fetcher = new PoliteFetcher();

export interface ImportRequest {
  username: string;
  timeClasses: TimeClass[];
  from?: Date;
  to?: Date;
}

export const TIME_CLASSES: readonly TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily'];

type Covered = Partial<Record<TimeClass, number>>;

/** What is already stored for one account: the game ids, and how far each time control goes. */
async function stored(username: string, account: Account | undefined) {
  const ids = new Set<string>();
  const newest: Covered = {};
  await db.games
    .where('account')
    .equals(username)
    .each((g) => {
      // Without the account: Chess.com's own id is what an import compares (D-272).
      ids.add(plainId(g.id));
      newest[g.timeClass] = Math.max(newest[g.timeClass] ?? 0, g.playedAt);
    });
  return { ids, covered: { ...newest, ...account?.importedUntil } as Covered };
}

/** Downloads games for one account and saves new ones. Returns how many were added. */
export async function importAccount(
  req: ImportRequest,
  onProgress?: (doneMonths: number, totalMonths: number, added: number) => void,
): Promise<number> {
  const username = req.username.trim().toLowerCase();
  const id = `chesscom:${username}`;
  const classes = req.timeClasses.length ? req.timeClasses : TIME_CLASSES;
  const startedAt = Date.now();
  const before = await db.accounts.get(id);
  const { ids: knownIds, covered } = await stored(username, before);
  const account: Account = {
    id,
    platform: 'chesscom',
    username,
    lastImportedAt: before?.lastImportedAt ?? null,
    importedUntil: covered,
  };

  let added = 0;
  for await (const batch of importChessCom({
    username,
    timeClasses: [...classes],
    from: req.from,
    to: req.to,
    knownIds,
    fetcher,
    onProgress: (d, t) => onProgress?.(d, t, added),
  })) {
    // Months arrive newest first. Writing the old limits before the first new game means an
    // import that stops halfway can't make a newer game look like the limit.
    if (!added) await db.accounts.put(account);
    await saveGames(batch);
    added += batch.length;
  }

  // Everything up to now is imported, unless the dates left out a part since the last time.
  const importedUntil = { ...covered };
  if (!req.to)
    for (const c of classes) {
      const until = covered[c];
      if (!req.from || until === undefined || req.from.getTime() <= until)
        importedUntil[c] = startedAt;
    }
  await db.accounts.put({ ...account, importedUntil, lastImportedAt: Date.now() });
  if (added) scheduleSync();
  // Before anyone starts an engine: another device may have analyzed these games (D-612).
  if (added && getSyncStatus().signedIn)
    await withSyncLock(takeAnalyses).catch((err: unknown) => {
      // Without internet the next sync does it.
      if (navigator.onLine !== false) reportError(err, 'Fetching analyses');
    });
  return added;
}

/**
 * Adds the games played since the last import, in every time control (D-087, D-400). It
 * asks Chess.com only for the months since then, usually one, so it takes a second or two
 * however many games there are. A time control that was never imported starts there too: its
 * older games come with "Import all games".
 *
 * It goes back to the start of the month, two days early, and skips the games already
 * here: Chess.com can publish a game hours after it was played.
 */
export async function importNewest(
  username: string,
  onProgress?: (doneMonths: number, totalMonths: number, added: number) => void,
): Promise<number> {
  const name = username.trim().toLowerCase();
  const account = await db.accounts.get(`chesscom:${name}`);
  const { covered } = await stored(name, account);
  const marks = Object.values(covered);
  // Nothing here yet (an account restored on a new device), or the first import stopped
  // halfway: take everything, or the older months would stay missing.
  if (!marks.length || account?.lastImportedAt === null)
    return importAccount({ username, timeClasses: [] }, onProgress);
  const since = new Date(Math.min(...marks) - 2 * 86_400_000);
  const from = new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), 1));
  return importAccount({ username, timeClasses: [], from }, onProgress);
}

/** The player's own accounts, last used first. The demo's account is not one. */
export async function ownAccounts(): Promise<Account[]> {
  const all = await db.accounts.toArray();
  return all
    .filter((a) => !a.sample)
    .sort((a, b) => (b.lastImportedAt ?? 0) - (a.lastImportedAt ?? 0));
}
