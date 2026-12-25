import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db';

/** The tables as they were at version 5, before the clock fix (D-072). */
const V5 = {
  accounts: 'id',
  games: 'id, account, playedAt, timeClass',
  analyses: 'gameId',
  mistakes: 'id, gameId, kind, positionKey, structureKey',
  syncQueue: '++id',
  reviews: 'puzzleId, dueAt',
  attempts: '++id, puzzleId, attemptedAt',
  settings: 'key',
  gameKeys: 'gameId',
  gameReviews: 'gameId',
};

describe('database upgrade to version 6 (D-072)', () => {
  it("recomputes each mistake's clock from its game, per ply", async () => {
    db.close();
    await Dexie.delete('movetrace');
    const old = new Dexie('movetrace');
    old.version(5).stores(V5);
    await old.open();
    await old.table('games').put({
      id: 'chesscom:1',
      // White's move 2 has no comment: the old reader gave the whole game no clocks.
      pgn: '1. e4 {[%clk 0:01:30]} 1... e5 {[%clk 0:02:00]} 2. Nf3 2... Nc6 {[%clk 0:01:50]} 3. Bc4 {[%clk 0:00:05]} *',
    });
    await old.table('mistakes').bulkPut([
      { id: 'chesscom:1:4', gameId: 'chesscom:1', ply: 4, clockSeconds: null },
      { id: 'chesscom:1:2', gameId: 'chesscom:1', ply: 2, clockSeconds: 77 },
      // Restored from the server, game never imported: left as it is.
      { id: 'chesscom:9:3', gameId: 'chesscom:9', ply: 3, clockSeconds: 12 },
    ]);
    old.close();

    await db.open();
    expect(db.verno).toBeGreaterThanOrEqual(6);
    expect((await db.mistakes.get('chesscom:1:4'))?.clockSeconds).toBe(5);
    expect((await db.mistakes.get('chesscom:1:2'))?.clockSeconds).toBeNull();
    expect((await db.mistakes.get('chesscom:9:3'))?.clockSeconds).toBe(12);
  });
});

describe('database upgrade to version 8 (D-079)', () => {
  it('adds line tactics to stored mistakes and queues their games for sync', async () => {
    db.close();
    await Dexie.delete('movetrace');
    const old = new Dexie('movetrace');
    old.version(7).stores(V5);
    await old.open();
    await old.table('games').put({ id: 'chesscom:1', pgn: '*' });
    await old.table('mistakes').bulkPut([
      {
        id: 'chesscom:1:10',
        gameId: 'chesscom:1',
        ply: 10,
        motifs: [],
        fenBefore: 'r3k3/7p/8/8/8/N7/8/6K1 w - - 0 1',
        playedUci: 'g1g2',
        // The better line: a quiet knight move, then a fork on c7.
        bestLine: ['a3b5', 'h7h6', 'b5c7', 'e8d7', 'c7a8'],
      },
      {
        id: 'chesscom:1:12',
        gameId: 'chesscom:1',
        ply: 12,
        motifs: ['hanging_piece'],
        fenBefore: 'r3k3/7p/8/8/8/N7/8/6K1 w - - 0 1',
        playedUci: 'g1g2',
      },
    ]);
    old.close();

    await db.open();
    expect((await db.mistakes.get('chesscom:1:10'))?.motifs).toEqual(['fork']);
    expect((await db.mistakes.get('chesscom:1:12'))?.motifs).toEqual(['hanging_piece']);
    const queued = await db.syncQueue.toArray();
    expect(queued.map((q) => q.payload)).toEqual([{ gameId: 'chesscom:1' }]);
  });
});

describe('database upgrade to version 10 (D-500)', () => {
  it('takes "hanging piece" off trades and queues their games for sync', async () => {
    db.close();
    await Dexie.delete('movetrace');
    const old = new Dexie('movetrace');
    old.version(9).stores(V5);
    await old.open();
    await old.table('games').put({ id: 'chesscom:1', pgn: '*' });
    const trade = {
      gameId: 'chesscom:1',
      motifs: ['hanging_piece'],
      fenBefore: '8/2r2pk1/6p1/8/8/1p3P2/2r3RP/1R4K1 w - - 4 51',
      playedUci: 'g2c2',
      refutationLine: ['b3c2', 'b1c1', 'g7f6'],
    };
    await old.table('mistakes').bulkPut([
      { ...trade, id: 'chesscom:1:100', ply: 100 },
      { ...trade, id: 'chesscom:1:102', ply: 102, refutationLine: undefined },
      // A damaged row must not stop the upgrade.
      { ...trade, id: 'chesscom:1:104', ply: 104, fenBefore: 'nonsense' },
    ]);
    old.close();

    await db.open();
    const motifs = (await db.mistakes.orderBy('id').toArray()).map((m) => m.motifs);
    expect(motifs).toEqual([[], ['hanging_piece'], ['hanging_piece']]);
    expect((await db.syncQueue.toArray()).map((q) => q.payload)).toEqual([
      { gameId: 'chesscom:1' },
    ]);
  });
});
