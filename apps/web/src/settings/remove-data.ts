import { otherViewId, plainId, sideToMove, type Game } from '@movetrace/core';
import { api } from '../account/api';
import { stampAttempts } from '../account/attempt-stamps';
import { forgetReminder } from '../account/reminder';
import { db } from '../data/db';
import { DEMO_ACCOUNT } from '../games/demo-file';
import { moveMistakes, VIEW_TABLES } from '../games/game-views';
import { disconnectLichess } from '../openings/lichess';
import { forgetWonBacks } from '../win/slipped-wins';
import { getSyncStatus, syncNow, withSyncLock } from '../account/sync';

/*
 * Taking things out of this browser (learn note 75): one Chess.com account (D-342), or
 * everything (D-345). The server always comes first. If it can't be reached, nothing is
 * removed, so the two never end up half done.
 */

/** A game the server had for the removed account. */
interface ServerGame {
  platformGameId: string;
  color: 'white' | 'black';
}

/**
 * Removes a Chess.com account with its games, analyses and puzzles, here and in the player's
 * account. The tries at its puzzles stay: the level and the streak are counted from them.
 */
export async function removeAccount(username: string): Promise<void> {
  const name = username.toLowerCase();
  // The server never had the demo (D-571).
  if (!getSyncStatus().signedIn || name === DEMO_ACCOUNT) return removeHere(name, []);
  // What still waits goes first, so the last tries count on other devices too.
  await syncNow();
  // No sync in between: it would bring back what is still on the server.
  await withSyncLock(async () => {
    const { games } = await api<{ games: ServerGame[] }>(
      'DELETE',
      `/sync/accounts/${encodeURIComponent(name)}`,
    );
    await removeHere(name, games);
  });
}

/** What was worked out for each game, by its id. */
const CACHES = () => [db.gameKeys, db.gameReviews, db.brilliants];

async function removeHere(name: string, onServer: ServerGame[]) {
  const tables = [...VIEW_TABLES(), ...CACHES(), db.positionEvals, db.settings, db.answers];
  await db.transaction('rw', tables, async () => {
    const games = await db.games.where('account').equals(name).toArray();
    const ids = games.map((g) => g.id);
    const puzzles = [
      ...(await db.mistakes.where('gameId').anyOf(ids).primaryKeys()),
      ...(await puzzlesWithoutGame(name, onServer)),
    ];

    await stampAttempts(puzzles);
    await db.mistakes.bulkDelete(puzzles);
    await db.reviews.bulkDelete(puzzles);
    await db.games.bulkDelete(ids);
    for (const table of [db.analyses, ...CACHES()]) await table.bulkDelete(ids);
    await forgetWonBacks(ids);
    await db.accounts.delete(`chesscom:${name}`);
    // The checked positions don't say whose they are (D-520). An account that stays gets its
    // own back from the next check, or from the next sync if the server still has them (D-631).
    await db.positionEvals.clear();
    await db.settings.delete('repeatsShared');
    // They are about games that are gone (D-620).
    await db.answers.clear();

    // The server refuses these now: they would wait in the queue forever.
    const gone = new Set<string>([...ids, ...puzzles]);
    await db.syncQueue
      .filter((i) => {
        const { gameId, puzzleId } = i.payload as { gameId?: string; puzzleId?: string };
        return gone.has(gameId ?? puzzleId ?? '');
      })
      .delete();

    // A game alone has the plain id (D-272). It is free now, so the other player's view
    // of the same game takes it.
    const freed = games.filter((g) => g.id === plainId(g.id));
    const views = await db.games.bulkGet(freed.map((g) => otherViewId(g.id, g.opponent)));
    for (const view of views) if (view) await takePlainId(view);
  });
}

/**
 * Puzzles that a restore brought without their games. When this is the only account, they are
 * all from it. Otherwise the mistake says it (D-361). Older ones don't: then only the server
 * knows, and in a game between two of the player's accounts the side to move decides.
 */
async function puzzlesWithoutGame(name: string, onServer: ServerGame[]): Promise<string[]> {
  const only = (await db.accounts.count()) <= 1;
  const color = new Map(onServer.map((g) => [`chesscom:${g.platformGameId}`, g.color]));
  const onServerToo = new Set([...color.keys()].flatMap((id) => [id, otherViewId(id, name)]));
  const mistakes = only
    ? await db.mistakes.toArray()
    : await db.mistakes.filter((m) => m.account === name || onServerToo.has(m.gameId)).toArray();
  const here = new Set<string>(await db.games.toCollection().primaryKeys());
  return mistakes
    .filter((m) => !here.has(m.gameId))
    .filter((m) => {
      if (only) return true;
      if (m.account) return m.account === name;
      return sideToMove(m.fenBefore) === color.get(plainId(m.gameId));
    })
    .map((m) => m.id);
}

async function takePlainId(view: Game) {
  const [from, to] = [view.id, plainId(view.id)];
  const [analysis, keys, review, brilliant] = await Promise.all([
    db.analyses.get(from),
    db.gameKeys.get(from),
    db.gameReviews.get(from),
    db.brilliants.get(from),
  ]);
  await db.games.put({ ...view, id: to });
  if (analysis) await db.analyses.put({ ...analysis, gameId: to });
  if (keys) await db.gameKeys.put({ ...keys, gameId: to });
  if (review) await db.gameReviews.put({ ...review, gameId: to });
  if (brilliant) await db.brilliants.put({ ...brilliant, gameId: to });
  await db.games.delete(from);
  for (const table of [db.analyses, ...CACHES()]) await table.delete(from);
  await moveMistakes(await db.mistakes.where('gameId').equals(from).toArray(), to);
  await db.syncQueue
    .filter((i) => (i.payload as { gameId?: string }).gameId === from)
    .modify((i) => {
      i.payload = { ...(i.payload as object), gameId: to };
    });
}

/**
 * Deletes everything Movetrace saved in this browser and logs out. Logging out comes first:
 * while the session is alive, the next visit would log in and restore everything (D-345).
 * Throws when that fails, and then nothing was deleted. The page must reload after it.
 */
export async function clearBrowser(loggedIn: boolean): Promise<void> {
  if (loggedIn) await api('POST', '/auth/logout');
  await forgetReminder();
  await disconnectLichess();
  await db.delete();
  for (const store of [localStorage, sessionStorage])
    for (const key of Object.keys(store)) if (key.startsWith('movetrace')) store.removeItem(key);
}
