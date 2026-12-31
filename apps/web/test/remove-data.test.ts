import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '@movetrace/core';
import { db, type StoredMistake } from '../src/data/db';
import { loadProgress } from '../src/progress/progress';
import { clearBrowser, removeAccount } from '../src/settings/remove-data';
import { loadWonBacks, saveWonBack } from '../src/win/slipped-wins';
import { queueSync, resetSyncForTests, setSignedIn } from '../src/account/sync';

/* Removing one Chess.com account (D-342), and clearing the browser (D-345). */

/** White moves at even plies, Black at odd ones. */
const fen = (ply: number) => `4k3/8/8/8/8/8/8/4K3 ${ply % 2 ? 'b' : 'w'} - - 0 1`;

const game = (number: string, account: string, more: Partial<Game> = {}): Game => ({
  id: `chesscom:${number}`,
  platform: 'chesscom',
  platformGameId: number,
  account,
  url: `https://www.chess.com/game/live/${number}`,
  pgn: '1. e4 e5 *',
  playedAt: 1,
  timeControl: '600',
  timeClass: 'rapid',
  color: 'white',
  result: 'win',
  opponent: 'someone',
  playerRating: null,
  opponentRating: null,
  openingEco: null,
  ...more,
});

const mistake = (gameId: string, ply: number) =>
  ({
    id: `${gameId}:${ply}`,
    gameId,
    ply,
    fenBefore: fen(ply),
    playedUci: 'e1e2',
    playedSan: 'Ke2',
    bestUci: 'e1d1',
    winBefore: 60,
    winAfter: 20,
    kind: 'blunder',
    motifs: [],
  }) as unknown as StoredMistake;

const account = (username: string) =>
  db.accounts.put({
    id: `chesscom:${username}`,
    platform: 'chesscom',
    username,
    lastImportedAt: 1,
  });
const review = (puzzleId: string) => ({
  puzzleId,
  dueAt: 5,
  intervalDays: 1,
  ease: 2.5,
  successStreak: 1,
  retired: false,
});
const attempt = (puzzleId: string, attemptedAt = Date.UTC(2026, 10, 20, 12)) => ({
  puzzleId,
  solved: true,
  secondsTaken: 5,
  attemptedAt,
});
/** A game with its mistake, analysis and caches, practiced once. */
async function add(g: Game, ply: number) {
  await db.games.put(g);
  await db.mistakes.put(mistake(g.id, ply));
  await db.analyses.put({ gameId: g.id, depth: 14, positions: [], analyzedAt: 1, ms: 1 });
  await db.gameKeys.put({ gameId: g.id, keys: [g.account] });
  await db.gameReviews.put({ gameId: g.id, analyzedAt: 1, seconds: [] });
  await db.brilliants.put({ gameId: g.id, analyzedAt: 1, plies: [ply], seconds: {} });
  await db.reviews.put(review(`${g.id}:${ply}`));
  await db.attempts.add(attempt(`${g.id}:${ply}`));
}
const keys = async () =>
  Object.fromEntries(
    await Promise.all(
      (
        [
          'accounts',
          'games',
          'analyses',
          'gameKeys',
          'gameReviews',
          'brilliants',
          'mistakes',
          'reviews',
        ] as const
      )
        .map((t) => db.table(t))
        .map(async (t) => [t.name, (await t.toCollection().primaryKeys()).map(String).sort()]),
    ),
  ) as Record<string, string[]>;

let answers: Record<string, () => Response>;
let calls: string[];
const json = (data: unknown) => () =>
  new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });

beforeEach(async () => {
  resetSyncForTests();
  await db.delete();
  await db.open();
  calls = [];
  const empty = { accounts: [], mistakes: [], reviews: [], attempts: [] };
  answers = {
    'GET /api/sync/changes': json({
      ...empty,
      settings: { dailyGoal: 5 },
      cursor: 'c',
      more: false,
    }),
    'POST /api/sync/games': json({ newer: [] }),
    'POST /api/sync/progress': () => {
      throw new Error('replaced below');
    },
    'POST /api/auth/logout': () => new Response(null, { status: 204 }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const name = `${init.method} ${url.split('?')[0]!}`;
      calls.push(name);
      if (name === 'POST /api/sync/progress') {
        const body = JSON.parse(String(init.body)) as Record<string, { clientId: number }[]>;
        const savedIds = [...body.reviews!, ...body.attempts!].map((x) => x.clientId);
        return json({ saved: savedIds.length, skipped: 0, savedIds })();
      }
      const answer = answers[name];
      if (!answer) throw new TypeError('Failed to fetch');
      return answer();
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('removing a Chess.com account', () => {
  it('takes its games and puzzles, and leaves the other accounts alone', async () => {
    await account('ann');
    await account('bob');
    await add(game('1', 'ann'), 2);
    await add(game('2', 'bob'), 4);
    await queueSync('game', { gameId: 'chesscom:1' });
    await queueSync('attempt', attempt('chesscom:1:2'));
    await queueSync('game', { gameId: 'chesscom:2' });
    // A checked position names no account, so it goes too (D-520).
    await db.positionEvals.put({ key: fen(2), eval: { cp: 5 }, bestUci: 'e1d1' });
    // So does what the big sums said last time (D-620).
    await db.answers.put({ key: 'dejaVu|', release: 'dev', at: 1, result: {} });
    await saveWonBack('chesscom:1', true, 5);
    await saveWonBack('chesscom:2', true, 5);

    await removeAccount('Ann');
    expect(await db.positionEvals.count()).toBe(0);
    expect(await db.answers.count()).toBe(0);
    expect(Object.keys(await loadWonBacks())).toEqual(['chesscom:2']);
    const only = ['chesscom:2'];
    expect(await keys()).toEqual({
      accounts: ['chesscom:bob'],
      games: only,
      analyses: only,
      gameKeys: only,
      gameReviews: only,
      brilliants: only,
      mistakes: ['chesscom:2:4'],
      reviews: ['chesscom:2:4'],
    });
    // The server takes a game won back in any case, so those rows may stay (D-629).
    const waiting = await db.syncQueue.filter((i) => i.kind !== 'result').toArray();
    expect(waiting.map((i) => i.payload)).toEqual([{ gameId: 'chesscom:2' }]);
    expect(calls).toEqual([]); // Not logged in: nothing to ask the server.
  });

  it('keeps the level and the streak', async () => {
    await account('ann');
    await add(game('1', 'ann'), 2);
    await db.settings.put({ key: 'dailyGoal', value: 3 });
    for (let i = 1; i < 3; i++)
      await db.attempts.add(attempt('chesscom:1:2', Date.UTC(2026, 10, 20, 12) + i));
    const now = Date.UTC(2026, 10, 20, 13);
    const before = await loadProgress(now);
    expect(before.streak.current).toBe(1);

    await removeAccount('ann');
    const after = await loadProgress(now);
    expect(after.xp).toBe(before.xp);
    expect(after.streak).toEqual(before.streak);
  });

  it("gives the plain id to the other player's view of the same game (D-272)", async () => {
    await account('ann');
    await account('bob');
    await add(game('7', 'ann', { opponent: 'Bob' }), 2);
    const theirs = game('7', 'bob', { id: 'chesscom:7@bob', color: 'black', opponent: 'Ann' });
    await add(theirs, 3);
    await queueSync('game', { gameId: 'chesscom:7@bob' });
    await queueSync('attempt', attempt('chesscom:7@bob:3'));

    await removeAccount('ann');
    const only = ['chesscom:7'];
    expect(await keys()).toEqual({
      accounts: ['chesscom:bob'],
      games: only,
      analyses: only,
      gameKeys: only,
      gameReviews: only,
      brilliants: only,
      mistakes: ['chesscom:7:3'],
      reviews: ['chesscom:7:3'],
    });
    expect(await db.games.get('chesscom:7')).toMatchObject({ account: 'bob', color: 'black' });
    expect((await db.gameKeys.get('chesscom:7'))!.keys).toEqual(['bob']);
    expect((await db.attempts.toArray()).map((a) => a.puzzleId).sort()).toEqual([
      'chesscom:7:2',
      'chesscom:7:3',
    ]);
    expect((await db.syncQueue.toArray()).map((i) => i.payload)).toMatchObject([
      { gameId: 'chesscom:7' },
      { puzzleId: 'chesscom:7:3' },
    ]);
  });

  it('logged in: sends what waits, then removes it on the server, then here', async () => {
    await setSignedIn(true);
    await account('ann');
    await account('bob');
    await add(game('1', 'ann'), 2);
    await queueSync('attempt', attempt('chesscom:1:2'));
    // Puzzles that a restore brought without their games: 8 is Ann's, 9 is Bob's.
    await db.mistakes.bulkPut([
      mistake('chesscom:8', 2),
      mistake('chesscom:8', 3),
      mistake('chesscom:9', 2),
    ]);
    answers['DELETE /api/sync/accounts/ann'] = json({
      games: [
        { platformGameId: '1', color: 'white' },
        { platformGameId: '8', color: 'white' },
      ],
    });

    // This browser already asked whose its puzzles are (D-361).
    await db.settings.put({ key: 'accountsKnown', value: true });
    await removeAccount('ann');
    expect(calls).toEqual([
      'POST /api/sync/progress',
      'GET /api/sync/changes',
      'DELETE /api/sync/accounts/ann',
    ]);
    // Move 3 of game 8 was Black's: it belongs to the other account.
    expect((await keys()).mistakes).toEqual(['chesscom:8:3', 'chesscom:9:2']);
  });

  it('removes nothing when the server cannot be reached', async () => {
    await setSignedIn(true);
    await account('ann');
    await add(game('1', 'ann'), 2);
    const before = await keys();
    await expect(removeAccount('ann')).rejects.toThrow('Failed to fetch');
    expect(await keys()).toEqual(before);
  });

  it('logged out: takes puzzles without a game that name the account (D-361)', async () => {
    await Promise.all(['ann', 'ben'].map(account));
    await db.mistakes.bulkPut([
      { ...mistake('chesscom:8', 4), account: 'ann' },
      { ...mistake('chesscom:9', 4), account: 'ben' },
      mistake('chesscom:10', 4),
    ]);
    await removeAccount('ann');
    expect((await keys()).mistakes).toEqual(['chesscom:10:4', 'chesscom:9:4']);
  });

  it('takes puzzles without a game too when it was the only account', async () => {
    await account('ann');
    await db.mistakes.put(mistake('chesscom:8', 2));
    await removeAccount('ann');
    expect(await db.mistakes.count()).toBe(0);
  });
});

describe('clearing this browser', () => {
  /** A stand-in for the browser's own storage. */
  const storage = (data: Record<string, string>) =>
    Object.defineProperties(data, {
      removeItem: { value: (key: string) => void delete data[key] },
    }) as unknown as Storage;

  it('logs out, then deletes the database and every choice, but nothing of others', async () => {
    const local = storage({
      'movetrace-theme': 'dark',
      'movetrace:account': 'ann',
      'movetrace:lichess-token': 'secret',
      other: '1',
    });
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', storage({ 'movetrace:reload-reason': 'x' }));
    await add(game('1', 'ann'), 2);

    await clearBrowser(true);
    expect(calls).toEqual(['POST /api/auth/logout']);
    expect(Object.keys(local)).toEqual(['other']);
    expect(Object.keys(sessionStorage)).toEqual([]);
    await db.open();
    expect(await db.games.count()).toBe(0);
  });

  it('deletes nothing when logging out fails: the next visit would restore it all', async () => {
    delete answers['POST /api/auth/logout'];
    await add(game('1', 'ann'), 2);
    await expect(clearBrowser(true)).rejects.toThrow('Failed to fetch');
    expect(await db.games.count()).toBe(1);
  });
});
