import {
  fromChessCom,
  importChessCom,
  plainId,
  PoliteFetcher,
  type ChessComGame,
  type Game,
  type TimeClass,
} from '@movetrace/core';
import { db, type Account } from './db';
import { scheduleSync } from './sync';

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
  return added;
}

/**
 * Adds the games played since the last import, in the time controls imported before
 * (D-087). It asks Chess.com only for the months since then, usually one, so it takes a
 * second or two however many games there are.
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
  const timeClasses = TIME_CLASSES.filter((c) => covered[c] !== undefined);
  // Nothing here yet (an account restored on a new device): newest means everything.
  if (!timeClasses.length) return importAccount({ username, timeClasses: [] }, onProgress);
  // The first import stopped halfway: finish it, or its older months would stay missing.
  if (account && account.lastImportedAt === null)
    return importAccount({ username, timeClasses }, onProgress);
  const since = new Date(Math.min(...timeClasses.map((c) => covered[c]!)) - 2 * 86_400_000);
  const from = new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), 1));
  return importAccount({ username, timeClasses, from }, onProgress);
}

/** The player's own accounts, last used first. The sample games' account is not one. */
export async function ownAccounts(): Promise<Account[]> {
  const all = await db.accounts.toArray();
  return all
    .filter((a) => !a.sample)
    .sort((a, b) => (b.lastImportedAt ?? 0) - (a.lastImportedAt ?? 0));
}

/** The account the sample games belong to: a month of the developer's own games. */
export const SAMPLE_ACCOUNT = 'haseebatchess';

/**
 * Loads a month of real games (opponents anonymized) that ship with the app, so anyone can
 * see the whole flow without a Chess.com username. They are saved like imported games of
 * SAMPLE_ACCOUNT, and can be removed on Settings like any other data. Returns the games.
 */
export async function importSample(): Promise<Game[]> {
  const res = await fetch('/sample/games.json');
  if (!res.ok) throw new Error(`The sample games could not be loaded (${res.status}).`);
  const month = (await res.json()) as { games: ChessComGame[] };
  const games = month.games
    .map((g) => fromChessCom(g, SAMPLE_ACCOUNT))
    .filter((g): g is Game => g !== null);
  await saveGames(games);
  // Never over a real import of the same account.
  const id = `chesscom:${SAMPLE_ACCOUNT}`;
  if (!(await db.accounts.get(id)))
    await db.accounts.put({
      id,
      platform: 'chesscom',
      username: SAMPLE_ACCOUNT,
      lastImportedAt: Date.now(),
      sample: true,
    });
  return games.sort((a, b) => b.playedAt - a.playedAt);
}
