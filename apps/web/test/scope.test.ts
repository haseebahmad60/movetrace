import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Game } from '@movetrace/core';
import { db, type Account, type StoredMistake } from '../src/data/db';
import {
  accountsWithoutGames,
  chooseAccount,
  forgetScopeAccount,
  newestGames,
  scopeAccount,
  scopedAttempts,
  scopedGames,
  scopedMistakes,
  setScopeAccount,
  showImported,
} from '../src/data/scope';
import { loadGameRows, loadHomeStart } from '../src/progress/stats';

const game = (id: string, account: string, playedAt: number): Game => ({
  id,
  platform: 'chesscom',
  account,
  platformGameId: id.split(':')[1]!,
  url: 'https://www.chess.com/game/live/1',
  pgn: '1. e4 e5 *',
  playedAt,
  timeControl: '180',
  timeClass: 'blitz',
  color: 'white',
  result: 'win',
  opponent: 'x',
  playerRating: 1200,
  opponentRating: 1200,
  openingEco: null,
});

const mistake = (gameId: string): StoredMistake =>
  ({
    id: `${gameId}:3`,
    gameId,
    ply: 3,
    kind: 'blunder',
    motifs: [],
    positionKey: gameId,
    fenBefore: '8 w',
    bestUci: gameId,
  }) as unknown as StoredMistake;

describe('account filter (D-078)', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
    await db.games.bulkPut([game('chesscom:1', 'alice', 1), game('chesscom:2', 'bob', 2)]);
    await db.mistakes.bulkPut([
      mistake('chesscom:1'),
      mistake('chesscom:2'),
      mistake('chesscom:9'),
    ]);
  });
  afterEach(forgetScopeAccount);

  it('shows everything when no account is chosen', async () => {
    expect((await scopedGames()).map((g) => g.id).sort()).toEqual(['chesscom:1', 'chesscom:2']);
    expect(await scopedMistakes()).toHaveLength(3);
  });

  it("keeps one account's games and mistakes apart from the other's", async () => {
    setScopeAccount('Bob');
    expect((await scopedGames()).map((g) => g.id)).toEqual(['chesscom:2']);
    // A mistake whose game is not here (restored from the server) has no known account.
    expect((await scopedMistakes()).map((m) => m.gameId)).toEqual(['chesscom:2']);
    const rows = await loadGameRows();
    expect(rows.map((r) => [r.game.id, r.blunders + r.mistakes])).toEqual([['chesscom:2', 1]]);
  });

  it('counts a mistake without its game when the server said whose it is (D-361)', async () => {
    await db.mistakes.put({ ...mistake('chesscom:8'), account: 'bob' });
    setScopeAccount('bob');
    expect((await scopedMistakes()).map((m) => m.gameId)).toEqual(['chesscom:2', 'chesscom:8']);
    setScopeAccount('alice');
    expect((await scopedMistakes()).map((m) => m.gameId)).toEqual(['chesscom:1']);
  });

  it("leaves out tries at the other account's puzzles, and takes the level from its own games", async () => {
    await db.mistakes.put({ ...mistake('chesscom:8'), account: 'alice' });
    const tried = (puzzleId: string) => ({
      puzzleId,
      solved: true,
      secondsTaken: 5,
      attemptedAt: 9,
    });
    await db.attempts.bulkAdd(['1:3', '2:3', '8:3', '77:3'].map((x) => tried(`chesscom:${x}`)));
    setScopeAccount('bob');
    expect((await scopedAttempts()).map((x) => x.puzzleId)).toEqual([
      'chesscom:2:3',
      'chesscom:77:3',
    ]);
    setScopeAccount('alice');
    expect((await newestGames(5)).map((g) => g.id)).toEqual(['chesscom:1']);
    setScopeAccount('');
    expect(await scopedAttempts()).toHaveLength(4);
  });
});

describe('which account is shown (D-360)', () => {
  const account = (username: string, lastImportedAt: number | null, sample?: true) => ({
    id: `chesscom:${username}`,
    platform: 'chesscom' as const,
    username,
    lastImportedAt,
    ...(sample && { sample }),
  });
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
    forgetScopeAccount();
  });
  afterEach(forgetScopeAccount);

  it('picks the account with the most games when nobody chose', async () => {
    await db.accounts.bulkPut([account('main', 1), account('practice', 2)]);
    await db.games.bulkPut([
      game('chesscom:1', 'main', 1),
      game('chesscom:2', 'main', 2),
      game('chesscom:3', 'practice', 3),
    ]);
    await chooseAccount();
    expect(scopeAccount()).toBe('main');
  });

  it('keeps a choice, also the choice for all accounts', async () => {
    await db.accounts.bulkPut([account('main', 1), account('practice', 2)]);
    await db.games.put(game('chesscom:1', 'main', 1));
    for (const choice of ['practice', '']) {
      setScopeAccount(choice);
      await chooseAccount();
      expect(scopeAccount()).toBe(choice);
    }
    showImported('main');
    expect(scopeAccount()).toBe('');
  });

  it('shows the account that was imported', () => {
    setScopeAccount('main');
    showImported(' Practice ');
    expect(scopeAccount()).toBe('practice');
  });

  it('goes by puzzles when no games are here yet, and waits while there is nothing', async () => {
    await db.accounts.bulkPut([account('main', null), account('practice', null)]);
    await chooseAccount();
    expect(scopeAccount()).toBe('');
    await db.mistakes.put({ ...mistake('chesscom:8'), account: 'practice' });
    await chooseAccount();
    expect(scopeAccount()).toBe('practice');
  });

  it("prefers the player's own games to the sample", async () => {
    await db.accounts.bulkPut([account('sample', 1, true), account('me', 2)]);
    await db.games.bulkPut([
      game('chesscom:1', 'sample', 1),
      game('chesscom:2', 'sample', 2),
      game('chesscom:3', 'me', 3),
    ]);
    await chooseAccount();
    expect(scopeAccount()).toBe('me');
  });
});

describe('games that a login did not bring (D-630)', () => {
  const account = (username: string, over: Partial<Account> = {}): Account => ({
    id: `chesscom:${username}`,
    platform: 'chesscom',
    username,
    lastImportedAt: null,
    ...over,
  });
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
    await db.accounts.bulkPut([account('alice'), account('bob')]);
  });
  afterEach(forgetScopeAccount);

  it('are those of own accounts that were never imported here', async () => {
    await db.accounts.bulkPut([
      account('demo', { sample: true }),
      // An import that found nothing: the player chose dates without games, for example.
      account('carol', { lastImportedAt: 5 }),
      // An import that stopped halfway.
      account('dave'),
    ]);
    await db.games.put(game('chesscom:4', 'dave', 4));
    expect(await accountsWithoutGames()).toEqual(['alice', 'bob']);
  });

  it('start with the account on the page, and matter only when its games are missing', async () => {
    setScopeAccount('bob');
    expect(await accountsWithoutGames()).toEqual(['bob', 'alice']);
    await db.games.put(game('chesscom:2', 'bob', 2));
    expect(await accountsWithoutGames()).toEqual([]);
    setScopeAccount('alice');
    expect(await accountsWithoutGames()).toEqual(['alice']);
  });

  it('are named on the home page beside the next puzzle, until a game is here', async () => {
    await db.mistakes.put({ ...mistake('chesscom:1'), account: 'alice', goodMoves: 1 });
    expect(await loadHomeStart()).toMatchObject({
      games: 0,
      next: { id: 'chesscom:1:3' },
      nextGame: null,
      toFetch: ['alice', 'bob'],
    });
    await db.games.put(game('chesscom:1', 'alice', 1));
    expect(await loadHomeStart()).toMatchObject({ games: 1, toFetch: [] });
  });
});
