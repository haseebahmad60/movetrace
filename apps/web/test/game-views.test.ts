import { beforeEach, describe, expect, it } from 'vitest';
import {
  findMistakes,
  otherView,
  pliesFromPgn,
  type Game,
  type PositionAnalysis,
} from '@movetrace/core';
import { applyImport, buildBackup, parseBackup } from '../src/settings/backup';
import { db, type GameAnalysis, type StoredMistake } from '../src/data/db';
import { saveGames, settleOldGames } from '../src/games/game-views';
import { queueSync, resetSyncForTests } from '../src/account/sync';

/** White (ann) blunders the queen at ply 4, Black (bob) gives it back at ply 7. */
const PGN = `[White "Ann"]
[Black "Bob"]

1. e4 {[%clk 0:09:50]} e5 {[%clk 0:09:40]} 2. Qh5 {[%clk 0:09:00]} Nc6 {[%clk 0:09:30]}
3. Qxf7+ {[%clk 0:00:20]} Kxf7 {[%clk 0:09:20]} 4. Nf3 {[%clk 0:00:15]} Qh4 {[%clk 0:00:05]}
5. Nxh4 {[%clk 0:00:10]} 1-0`;
const PLIES = pliesFromPgn(PGN);
const POSITIONS: PositionAnalysis[] = [30, 30, 30, 30, 30, -300, -300, -300, 300, 300].map(
  (cp, i) => ({ eval: { cp }, bestUci: PLIES[i] && i !== 4 && i !== 7 ? PLIES[i].uci : 'a2a3' }),
);
POSITIONS[7]!.bestUci = 'a7a6';

const ann: Game = {
  id: 'chesscom:7',
  platform: 'chesscom',
  platformGameId: '7',
  account: 'ann',
  url: 'https://www.chess.com/game/live/7',
  pgn: PGN,
  playedAt: 1_700_000_000_000,
  timeClass: 'rapid',
  timeControl: '600',
  color: 'white',
  result: 'win',
  opponent: 'Bob',
  playerRating: 1500,
  opponentRating: 1400,
  openingEco: null,
};
const bob: Game = { ...otherView(ann), id: 'chesscom:7' };
const analysis = (gameId: string, analyzedAt = 100): GameAnalysis => ({
  gameId,
  depth: 14,
  positions: POSITIONS,
  analyzedAt,
  ms: 1,
});
const mistakesOf = (g: Game, id = g.id): StoredMistake[] =>
  findMistakes(id, PLIES, POSITIONS, g.color, g.timeControl).map((m) => ({
    ...m,
    id: `${id}:${m.ply}`,
  }));
const account = (username: string, lastImportedAt: number | null = 1) =>
  db.accounts.put({
    id: `chesscom:${username}`,
    platform: 'chesscom',
    username,
    lastImportedAt,
  });
const review = (puzzleId: string, successStreak = 1) => ({
  puzzleId,
  dueAt: 5,
  intervalDays: 1,
  ease: 2.5,
  successStreak,
  retired: false,
});
const attempt = (puzzleId: string, attemptedAt = 50) => ({
  puzzleId,
  solved: true,
  secondsTaken: 5,
  attemptedAt,
});

const owners = async () =>
  Object.fromEntries((await db.games.toArray()).map((g) => [g.id, [g.account, g.color]]));
const mistakeIds = async () => (await db.mistakes.toCollection().primaryKeys()).sort();
const queuedGames = async () =>
  (await db.syncQueue.toArray())
    .filter((i) => i.kind === 'game')
    .map((i) => (i.payload as { gameId: string }).gameId)
    .sort();

beforeEach(async () => {
  resetSyncForTests();
  await db.delete();
  await db.open();
});

describe('importing both players of a game (D-272)', () => {
  it.each([
    [ann, bob, 'chesscom:7@bob'],
    [bob, ann, 'chesscom:7@ann'],
  ])('keeps both, whoever came first', async (first, second, secondId) => {
    await account(first.account);
    await saveGames([first]);
    await db.analyses.put(analysis('chesscom:7'));
    await db.mistakes.bulkPut(mistakesOf(first));
    await account(second.account);
    await saveGames([second]);
    // Importing again, in any order, changes nothing.
    await saveGames([second]);
    await saveGames([first]);
    expect(await owners()).toEqual({
      'chesscom:7': [first.account, first.color],
      [secondId]: [second.account, second.color],
    });
    // The engine already looked at this game, so the second player's mistakes are there too.
    const ply = { white: 4, black: 7 };
    expect(await mistakeIds()).toEqual(
      [`chesscom:7:${ply[first.color]}`, `${secondId}:${ply[second.color]}`].sort(),
    );
    expect(await db.gameKeys.get(secondId)).toBeDefined();
  });

  it('keeps the first import as it was: a game alone needs no other id', async () => {
    await account('ann');
    await saveGames([ann]);
    expect(await owners()).toEqual({ 'chesscom:7': ['ann', 'white'] });
    expect(await db.syncQueue.count()).toBe(0);
  });
});

describe('putting games from an older version in order (D-272)', () => {
  /** Ann was imported and analyzed, then Bob's import took the game over. */
  async function damaged(opponentImported: number | null = 1) {
    await account('ann', opponentImported);
    await account('bob');
    await db.games.put(bob);
    await db.analyses.put(analysis('chesscom:7'));
    await db.mistakes.bulkPut(mistakesOf(ann, 'chesscom:7'));
    await db.reviews.put(review('chesscom:7:4', 3));
    await db.attempts.add(attempt('chesscom:7:4'));
    await queueSync('attempt', attempt('chesscom:7:4'));
  }

  it("brings back the lost game with that player's mistakes and progress", async () => {
    await damaged();
    await settleOldGames();
    expect(await owners()).toEqual({
      'chesscom:7': ['bob', 'black'],
      'chesscom:7@ann': ['ann', 'white'],
    });
    expect(await mistakeIds()).toEqual(['chesscom:7:7', 'chesscom:7@ann:4']);
    expect(await db.reviews.toArray()).toEqual([review('chesscom:7@ann:4', 3)]);
    expect((await db.attempts.toArray()).map((a) => a.puzzleId)).toEqual(['chesscom:7@ann:4']);
    const queued = (await db.syncQueue.toArray()).filter((i) => i.kind === 'attempt');
    expect(new Set(queued.map((i) => (i.payload as { puzzleId: string }).puzzleId))).toEqual(
      new Set(['chesscom:7@ann:4']),
    );
    expect(await queuedGames()).toEqual(['chesscom:7', 'chesscom:7@ann']);
  });

  it('runs once', async () => {
    await damaged();
    await settleOldGames();
    await db.syncQueue.clear();
    await settleOldGames();
    expect(await db.syncQueue.count()).toBe(0);
  });

  it('moves mistakes of an account that came from sync, and its import completes it', async () => {
    await damaged(null);
    await settleOldGames();
    expect(await owners()).toEqual({ 'chesscom:7': ['bob', 'black'] });
    expect(await mistakeIds()).toEqual(['chesscom:7:7', 'chesscom:7@ann:4']);
    await saveGames([ann]);
    expect(await owners()).toMatchObject({ 'chesscom:7@ann': ['ann', 'white'] });
    expect(await db.reviews.get('chesscom:7@ann:4')).toMatchObject({ successStreak: 3 });
  });

  it('gives old mistakes the clock their move began with, and sends them once', async () => {
    await account('ann');
    await db.games.put(ann);
    await db.analyses.put(analysis('chesscom:7'));
    const old = mistakesOf(ann).map(({ clockBefore: _c, ...m }) => m);
    await db.mistakes.bulkPut(old);
    await settleOldGames();
    expect(await db.mistakes.get('chesscom:7:4')).toMatchObject({
      clockSeconds: 20,
      clockBefore: 540,
    });
    expect(await queuedGames()).toEqual(['chesscom:7']);
  });

  it('sends nothing when a game has no clocks', async () => {
    await account('ann');
    const pgn = PGN.replace(/ \{[^}]*\}/g, '');
    await db.games.put({ ...ann, pgn });
    await db.mistakes.bulkPut(
      mistakesOf(ann).map(({ clockBefore: _c, ...m }) => ({ ...m, clockSeconds: null })),
    );
    await settleOldGames();
    expect(await db.mistakes.get('chesscom:7:4')).toMatchObject({ clockBefore: null });
    expect(await queuedGames()).toEqual([]);
  });
});

describe('backups with both players (D-272)', () => {
  /** Bob first in the file: his view has the plain id there. */
  async function fileWithBobFirst() {
    await account('bob');
    await account('ann');
    await saveGames([bob]);
    await db.analyses.put(analysis('chesscom:7'));
    await db.mistakes.bulkPut(mistakesOf(bob));
    await saveGames([ann]);
    await db.reviews.put(review('chesscom:7@ann:4', 2));
    await db.attempts.add(attempt('chesscom:7@ann:4'));
    const text = JSON.stringify(await buildBackup());
    await db.delete();
    await db.open();
    return text;
  }

  it('comes back the same in an empty browser', async () => {
    const text = await fileWithBobFirst();
    await applyImport((await parseBackup(text)).backup, 'replace');
    expect(await owners()).toEqual({
      'chesscom:7': ['bob', 'black'],
      'chesscom:7@ann': ['ann', 'white'],
    });
    expect(await mistakeIds()).toEqual(['chesscom:7:7', 'chesscom:7@ann:4']);
  });

  it.each(['add', 'replace'] as const)(
    'finds the right player when Ann came first here (%s)',
    async (mode) => {
      const text = await fileWithBobFirst();
      await account('ann');
      await saveGames([ann]);
      await applyImport((await parseBackup(text)).backup, mode);
      expect(await owners()).toEqual({
        'chesscom:7': ['ann', 'white'],
        'chesscom:7@bob': ['bob', 'black'],
      });
      expect(await mistakeIds()).toEqual(['chesscom:7:4', 'chesscom:7@bob:7']);
      expect(await db.reviews.get('chesscom:7:4')).toMatchObject({ successStreak: 2 });
      expect((await db.attempts.toArray()).map((a) => a.puzzleId)).toEqual(['chesscom:7:4']);
    },
  );

  it('repairs an older file where one player had taken the game over', async () => {
    const file = {
      format: 'movetrace-backup',
      version: 3,
      exportedAt: 1,
      accounts: ['ann', 'bob'].map((username) => ({
        id: `chesscom:${username}`,
        platform: 'chesscom',
        username,
        lastImportedAt: 1,
      })),
      games: [bob],
      analyses: [analysis('chesscom:7')],
      mistakes: mistakesOf(ann, 'chesscom:7'),
      attempts: [attempt('chesscom:7:4')],
      reviews: [review('chesscom:7:4', 3)],
      settings: [],
    };
    await applyImport((await parseBackup(JSON.stringify(file))).backup, 'add');
    expect(await mistakeIds()).toEqual(['chesscom:7:7', 'chesscom:7@ann:4']);
    expect(await db.reviews.get('chesscom:7@ann:4')).toMatchObject({ successStreak: 3 });
  });
});
