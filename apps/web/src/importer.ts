import { importChessCom, PoliteFetcher, type TimeClass } from '@movetrace/core';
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
