import {
  fromChessCom,
  importChessCom,
  PoliteFetcher,
  type ChessComGame,
  type Game,
  type TimeClass,
} from '@movetrace/core';
import { db } from './db';

/** One fetcher for the whole app, so every import shares the same request queue. */
const fetcher = new PoliteFetcher();

export interface ImportRequest {
  username: string;
  timeClasses: TimeClass[];
  from?: Date;
  to?: Date;
}

/** Downloads games for one account and saves new ones. Returns how many were added. */
export async function importAccount(
  req: ImportRequest,
  onProgress?: (doneMonths: number, totalMonths: number, added: number) => void,
): Promise<number> {
  const username = req.username.trim().toLowerCase();
  const accountId = `chesscom:${username}`;
  const knownIds = new Set(
    (await db.games.where('account').equals(username).primaryKeys()) as string[],
  );

  let added = 0;
  for await (const batch of importChessCom({
    username,
    timeClasses: req.timeClasses,
    from: req.from,
    to: req.to,
    knownIds,
    fetcher,
    onProgress: (d, t) => onProgress?.(d, t, added),
  })) {
    await db.games.bulkPut(batch);
    added += batch.length;
  }

  await db.accounts.put({
    id: accountId,
    platform: 'chesscom',
    username,
    lastImportedAt: Date.now(),
  });
  return added;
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
  await db.games.bulkPut(games);
  await db.accounts.put({
    id: `chesscom:${SAMPLE_ACCOUNT}`,
    platform: 'chesscom',
    username: SAMPLE_ACCOUNT,
    lastImportedAt: Date.now(),
  });
  return games.sort((a, b) => b.playedAt - a.playedAt);
}
