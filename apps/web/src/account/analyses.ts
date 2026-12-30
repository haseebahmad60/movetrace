import {
  otherViewId,
  packPosition,
  unpackPosition,
  type Game,
  type PackedPosition,
} from '@movetrace/core';
import { db, type GameAnalysis, type ServerAnalysis } from '../data/db';
import { DEMO_ID } from '../games/demo-file';
import { api } from './api';

/*
 * The engine's results on every device (D-612, learn note 122). A game's results go to the
 * server together with its mistakes. A sync brings back only which games have results there
 * (`serverAnalyses`), because the moves come from Chess.com and may not be here yet. The
 * results themselves are fetched for the games that are here.
 */

const FETCH = 100;

interface PackedAnalysis {
  depth: number;
  history?: true;
  positions: PackedPosition[];
}

/** What is sent with a game. Not when its mistakes are from a newer analysis than these. */
export function toServerAnalysis(a: GameAnalysis | undefined): PackedAnalysis | undefined {
  if (!a || a.supersededAt) return undefined;
  return {
    depth: a.depth,
    ...(a.history && { history: true }),
    positions: a.positions.map(packPosition),
  };
}

type Key = [account: string, platformGameId: string];
const keyOf = (a: ServerAnalysis): Key => [a.account, a.platformGameId];

/** The games of this browser that are meant, in the same order. A game can have two views (D-272). */
async function localGames(rows: ServerAnalysis[]): Promise<(Game | undefined)[]> {
  const plain = rows.map((r) => `chesscom:${r.platformGameId}`);
  const [first, second] = await Promise.all([
    db.games.bulkGet(plain),
    db.games.bulkGet(plain.map((id, k) => otherViewId(id, rows[k]!.account))),
  ]);
  return rows.map((r, k) => (first[k]?.account === r.account ? first[k] : second[k]));
}

/**
 * Fetches the results of the games that are here. Call it after the server's mistakes were
 * read, never before: mistakes of an analysis that is here already are skipped (D-273).
 */
export async function takeAnalyses(): Promise<number> {
  let taken = 0;
  const waiting = await db.serverAnalyses.toArray();
  const games = await localGames(waiting);
  const have = await db.analyses.bulkGet(games.map((g) => g?.id ?? ''));
  const old = waiting.filter((w, k) => (have[k]?.analyzedAt ?? 0) >= w.analyzedAt);
  await db.serverAnalyses.bulkDelete(old.map(keyOf));
  const wanted = waiting
    .map((w, k) => ({ w, game: games[k] }))
    .filter(({ w, game }) => game && !old.includes(w))
    // The newest games first: they are what the player looks at.
    .sort((a, b) => b.game!.playedAt - a.game!.playedAt)
    .map(({ w }) => w);

  for (let i = 0; i < wanted.length; i += FETCH) {
    const part = wanted.slice(i, i + FETCH);
    const ids = [...new Set(part.map((w) => w.platformGameId))];
    const { analyses } = await api<{ analyses: (ServerAnalysis & PackedAnalysis)[] }>(
      'GET',
      `/sync/analyses?games=${encodeURIComponent(ids.join(','))}`,
    );
    const found = new Map(analyses.map((a) => [keyOf(a).join(), a]));
    taken += await save(part, found);
  }
  return taken;
}

async function save(
  part: ServerAnalysis[],
  found: Map<string, ServerAnalysis & PackedAnalysis>,
): Promise<number> {
  return db.transaction('rw', db.games, db.analyses, db.serverAnalyses, async () => {
    const games = await localGames(part);
    const have = await db.analyses.bulkGet(games.map((g) => g?.id ?? ''));
    const put: GameAnalysis[] = [];
    const done: ServerAnalysis[] = [];
    part.forEach((w, k) => {
      const a = found.get(keyOf(w).join());
      // Analyzed again since the list was read. Its mistakes and its new place on the list
      // come with the next sync.
      if (a && a.analyzedAt !== w.analyzedAt) return;
      done.push(w);
      const game = games[k];
      if (!a || !game || (have[k]?.analyzedAt ?? 0) >= a.analyzedAt) return;
      put.push({
        gameId: game.id,
        depth: a.depth,
        positions: a.positions.map(unpackPosition),
        analyzedAt: a.analyzedAt,
        ms: 0,
        ...(a.history && { history: true }),
      });
    });
    await db.analyses.bulkPut(put);
    await db.serverAnalyses.bulkDelete(done.map(keyOf));
    return put.length;
  });
}

const SENT = 'analysesSent';
/** Who got everything there is. The 2 says that the numbers of good moves went too (D-614). */
const everything = (userId: string) => `${userId}:2`;
const allSent = async (userId: string) =>
  (await db.settings.get(SENT))?.value === everything(userId);

/** Nothing from before belongs in this account by itself: the player is asked (D-344). */
export const skipOldAnalyses = (userId: string) =>
  db.settings.put({ key: SENT, value: everything(userId) });

/**
 * The games with a number of good moves, as long as those numbers were never sent (D-614). Call
 * it before a sync reads anything: a number that comes from the server needn't go back there.
 */
export async function countedGames(userId: string): Promise<string[]> {
  if (await allSent(userId)) return [];
  const counted = await db.mistakes.filter((m) => m.goodMoves !== undefined).toArray();
  return [...new Set(counted.map((m) => m.gameId))];
}

/**
 * Games that were synced before D-612 went without their engine results, and before D-614
 * without their numbers of good moves (`counted`). Queues them once per account, when the
 * server's list is complete here. Returns whether there are any.
 */
export async function queueOldAnalyses(userId: string, counted: string[] = []): Promise<boolean> {
  if (await allSent(userId)) return false;
  const tables = [db.games, db.analyses, db.serverAnalyses, db.settings, db.syncQueue];
  return db.transaction('rw', tables, async () => {
    const there = await db.serverAnalyses.toArray();
    const games = await localGames(there);
    const onServer = new Map(games.flatMap((g, k) => (g ? [[g.id, there[k]!.analyzedAt]] : [])));
    const queued = await db.syncQueue.filter((i) => i.kind === 'game').toArray();
    const known = new Set(queued.map((i) => (i.payload as { gameId: string }).gameId));
    const missing = new Set(counted);
    // Only the index: the results are the biggest rows here (D-532).
    await db.analyses.orderBy('analyzedAt').eachKey((at, { primaryKey }) => {
      const id = primaryKey as string;
      if ((onServer.get(id) ?? 0) < (at as number)) missing.add(id);
    });
    const send = [...missing].filter((id) => !id.startsWith(DEMO_ID) && !known.has(id));
    const createdAt = Date.now();
    await db.syncQueue.bulkAdd(
      send.map((gameId) => ({ kind: 'game', payload: { gameId }, createdAt })),
    );
    await skipOldAnalyses(userId);
    return send.length > 0;
  });
}
