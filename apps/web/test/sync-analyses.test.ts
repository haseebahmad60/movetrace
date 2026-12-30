import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '@movetrace/core';
import { queueOldAnalyses, takeAnalyses } from '../src/account/analyses';
import { queueSync, resetSyncForTests, setSignedIn, syncNow } from '../src/account/sync';
import { db, type GameAnalysis } from '../src/data/db';

/* The engine's results on every device (D-612). */

const POSITIONS = [
  { eval: { cp: 20 }, bestUci: 'e2e4', pv: ['e2e4', 'e7e5'] },
  { eval: { mate: -3 }, bestUci: null, pv: [] },
];
const PACKED = [
  [20, 'e2e4 e7e5'],
  ['#-3', ''],
];

const game = (id: string, more: Partial<Game> = {}) =>
  ({
    id: `chesscom:${id}`,
    platformGameId: id,
    account: 'tester',
    opponent: 'rival',
    pgn: '1. e4 *',
    playedAt: Number(id),
    ...more,
  }) as Game;
const analysis = (id: string, analyzedAt: number, more: Partial<GameAnalysis> = {}) =>
  ({
    gameId: `chesscom:${id}`,
    depth: 14,
    positions: POSITIONS,
    analyzedAt,
    ms: 5,
    ...more,
  }) as GameAnalysis;
const onList = (platformGameId: string, analyzedAt: number, account = 'tester') => ({
  account,
  platformGameId,
  analyzedAt,
});

/** What the server has, by "account,game". */
let there: Map<string, number>;
let listed: object[] | undefined;
let sent: { platformGameId: string; analysis?: object }[];
let asked: string[];

beforeEach(async () => {
  resetSyncForTests();
  there = new Map();
  listed = [];
  sent = [];
  asked = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const json = (data: object) => new Response(JSON.stringify(data));
    if (url.startsWith('/api/sync/analyses')) {
      const games = new URL(url, 'http://x').searchParams.get('games')!;
      asked.push(games);
      const ids = games.split(',');
      return json({
        analyses: [...there].flatMap(([key, analyzedAt]) => {
          const [account, platformGameId] = key.split(',') as [string, string];
          if (!ids.includes(platformGameId)) return [];
          return [{ ...onList(platformGameId, analyzedAt, account), depth: 14, positions: PACKED }];
        }),
      });
    }
    if (url === '/api/sync/games') {
      sent.push(...JSON.parse(String(init.body)).games);
      return json({ newer: [] });
    }
    if (url === '/api/sync/progress') return json({ saved: 0, skipped: 0, savedIds: [] });
    return json({
      accounts: [],
      mistakes: [],
      reviews: [],
      attempts: [],
      analyses: listed,
      settings: { dailyGoal: 5 },
      cursor: 'c',
      more: false,
    });
  });
  await db.delete();
  await db.open();
});
afterEach(() => vi.unstubAllGlobals());

const have = async (id: string) => (await db.analyses.get(`chesscom:${id}`))?.analyzedAt;

describe('fetching what another device analyzed', () => {
  it('saves it for the games that are here, and waits for the others', async () => {
    await db.games.bulkPut([game('1'), game('2')]);
    await db.analyses.put(analysis('2', 50));
    await db.serverAnalyses.bulkPut([onList('1', 50), onList('2', 50), onList('3', 50)]);
    there = new Map([
      ['tester,1', 50],
      ['tester,2', 50],
      ['tester,3', 50],
    ]);
    expect(await takeAnalyses()).toBe(1);
    // Game 2 is here already, and the moves of game 3 are not.
    expect(asked).toEqual(['1']);
    expect(await db.analyses.get('chesscom:1')).toMatchObject({
      analyzedAt: 50,
      positions: POSITIONS,
    });
    expect((await db.serverAnalyses.toArray()).map((w) => w.platformGameId)).toEqual(['3']);

    await db.games.put(game('3'));
    expect(await takeAnalyses()).toBe(1);
    expect(await db.serverAnalyses.count()).toBe(0);
  });

  it('replaces an older analysis, and never a newer one', async () => {
    await db.games.bulkPut([game('1'), game('2')]);
    await db.analyses.bulkPut([analysis('1', 10, { supersededAt: 50 }), analysis('2', 90)]);
    await db.serverAnalyses.bulkPut([onList('1', 50), onList('2', 50)]);
    there = new Map([
      ['tester,1', 50],
      ['tester,2', 50],
    ]);
    await takeAnalyses();
    expect(await have('1')).toBe(50);
    expect((await db.analyses.get('chesscom:1'))!.supersededAt).toBeUndefined();
    expect(await have('2')).toBe(90);
  });

  it('leaves results alone whose mistakes did not come yet', async () => {
    await db.games.put(game('1'));
    await db.serverAnalyses.put(onList('1', 50));
    there = new Map([['tester,1', 60]]);
    expect(await takeAnalyses()).toBe(0);
    expect(await have('1')).toBeUndefined();
    expect(await db.serverAnalyses.count()).toBe(1);
  });

  it('forgets a game that is gone from the server', async () => {
    await db.games.put(game('1'));
    await db.serverAnalyses.put(onList('1', 50));
    expect(await takeAnalyses()).toBe(0);
    expect(await db.serverAnalyses.count()).toBe(0);
  });

  it('finds the right view when both players of a game are here (D-272)', async () => {
    const other = game('1', { id: 'chesscom:1@rival', account: 'rival', opponent: 'tester' });
    await db.games.bulkPut([game('1'), other]);
    await db.serverAnalyses.put(onList('1', 50, 'rival'));
    there = new Map([['rival,1', 50]]);
    await takeAnalyses();
    expect(await db.analyses.toCollection().primaryKeys()).toEqual(['chesscom:1@rival']);
  });
});

describe('sending', () => {
  it('sends the results with the game, unless they are out of date', async () => {
    await db.games.bulkPut([game('1'), game('2')]);
    await db.analyses.bulkPut([analysis('1', 10), analysis('2', 10, { supersededAt: 50 })]);
    await queueSync('game', { gameId: 'chesscom:1' });
    await queueSync('game', { gameId: 'chesscom:2' });
    await syncNow();
    expect(sent.map((g) => g.analysis)).toEqual([{ depth: 14, positions: PACKED }, undefined]);
  });

  it('sends what was synced before without results, once', async () => {
    await db.games.bulkPut([game('1'), game('2'), game('3', { id: 'chesscom:demo-1' })]);
    await db.analyses.bulkPut([analysis('1', 10), analysis('2', 10), analysis('demo-1', 10)]);
    await db.settings.put({ key: 'syncUser', value: { id: 'u', email: 'a@b.c' } });
    await setSignedIn(true);
    listed = [onList('2', 10)];
    await syncNow();
    expect(sent.map((g) => g.platformGameId)).toEqual(['1']);
    await syncNow();
    expect(sent).toHaveLength(1);
  });

  it('waits when the server does not know about results yet', async () => {
    await db.games.put(game('1'));
    await db.analyses.put(analysis('1', 10));
    await db.settings.put({ key: 'syncUser', value: { id: 'u', email: 'a@b.c' } });
    listed = undefined;
    await syncNow();
    expect(sent).toEqual([]);
    expect(await queueOldAnalyses('u')).toBe(true);
  });
});
