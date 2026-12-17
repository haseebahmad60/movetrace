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
