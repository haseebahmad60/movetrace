import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { db, eachOf } from '../src/data/db';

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

describe('database upgrade to version 10 (D-500, D-502)', () => {
  it('takes "hanging piece" off trades, names free pieces, and queues their games for sync', async () => {
    db.close();
    await Dexie.delete('movetrace');
    const old = new Dexie('movetrace');
    old.version(9).stores(V5);
    await old.open();
    await old.table('games').bulkPut([
      { id: 'chesscom:1', pgn: '*' },
      { id: 'chesscom:2', pgn: '1. e4 Nf6 2. e5 Nd5 3. c4 Nb6 4. d4 a6 5. c5 h6 6. a3 *' },
    ]);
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
      {
        id: 'chesscom:2:10',
        gameId: 'chesscom:2',
        ply: 10,
        motifs: ['pin'],
        fenBefore: 'rnbqkb1r/1pppppp1/pn5p/2P1P3/3P4/8/PP3PPP/RNBQKBNR w KQkq - 0 6',
        playedUci: 'a2a3',
        bestLine: ['c5b6', 'c7b6'],
      },
    ]);
    old.close();

    await db.open();
    const motifs = (await db.mistakes.orderBy('id').toArray()).map((m) => m.motifs);
    expect(motifs).toEqual([[], ['hanging_piece'], ['hanging_piece'], ['free_piece', 'pin']]);
    expect((await db.syncQueue.toArray()).map((q) => q.payload)).toEqual([
      { gameId: 'chesscom:1' },
      { gameId: 'chesscom:2' },
    ]);
  });
});

describe('database upgrade to version 12 (D-532)', () => {
  it('leaves analyses and position keys as they are, and finds the new ones by index', async () => {
    db.close();
    await Dexie.delete('movetrace');
    const old = new Dexie('movetrace');
    old.version(11).stores({ ...V5, gameReviews: 'gameId, deep.depth', positionEvals: 'key' });
    await old.open();
    const analysis = (analyzedAt: number) => ({
      gameId: `chesscom:${10 - analyzedAt}`,
      depth: 14,
      positions: [{ eval: { cp: 20 }, bestUci: 'e2e4', pv: ['e2e4'] }],
      analyzedAt,
      ms: 1,
    });
    const keys = [
      { gameId: 'chesscom:7', keys: ['a', 'b'] },
      // Named by the rules before D-500, which kept no version.
      { gameId: 'chesscom:8', keys: ['a'], tactics: { analyzedAt: 2, byPly: {} } },
      { gameId: 'chesscom:9', keys: ['a'], tactics: { analyzedAt: 1, byPly: {}, rules: 2 } },
    ];
    await old.table('analyses').bulkPut([analysis(3), analysis(1), analysis(2)]);
    await old.table('gameKeys').bulkPut(keys);
    old.close();

    await db.open();
    expect(await db.analyses.orderBy('analyzedAt').toArray()).toEqual([1, 2, 3].map(analysis));
    expect(await db.gameKeys.toArray()).toEqual(keys);
    const named = db.gameKeys.orderBy('[tactics.analyzedAt+tactics.rules]');
    expect(await named.primaryKeys()).toEqual(['chesscom:9']);
    // Nothing changed that the account needs to hear about.
    expect(await db.syncQueue.count()).toBe(0);
  });
});

describe('eachOf', () => {
  it('gives each row that was asked for once, also when there are many', async () => {
    const id = (i: number) => `chesscom:${i}`;
    await db.gameKeys.clear();
    await db.gameKeys.bulkPut(Array.from({ length: 450 }, (_, i) => ({ gameId: id(i), keys: [] })));
    const read = async (ids: string[]) => {
      const got: string[] = [];
      await eachOf('gameKeys', ids, (row) => got.push(row.gameId));
      return got;
    };
    expect(await read([id(7), 'chesscom:none', id(3)])).toEqual([id(7), id(3)]);
    const most = Array.from({ length: 440 }, (_, i) => id(i));
    expect((await read([...most, 'chesscom:none'])).sort()).toEqual(most.sort());
    expect(await read([])).toEqual([]);
  });
});
