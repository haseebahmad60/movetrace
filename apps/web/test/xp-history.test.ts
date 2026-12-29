import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { puzzleFromMistake, type Game } from '@movetrace/core';
import { db, type StoredMistake } from '../src/data/db';
import { Engine, type WorkerLike } from '../src/engine/engine';
import { analyzeGame } from '../src/engine/analyze';
import { applyImport, buildBackup, parseBackup } from '../src/settings/backup';
import { loadProgress } from '../src/progress/progress';
import { recordAttempt } from '../src/puzzles/puzzles';
import { resetSyncForTests, syncNow } from '../src/account/sync';

/*
 * Historical XP (D-074): an attempt's XP must not change when its mistake is removed,
 * changed or archived, after a backup round trip, after a restore on a new device, or
 * after a reload.
 */

const START = '4k3/8/8/8/8/8/R7/1R2K3 w - - 0 1';

function mistake(over: Partial<StoredMistake> = {}): StoredMistake {
  return {
    id: 'chesscom:1:0',
    gameId: 'chesscom:1',
    ply: 0,
    fenBefore: START,
    playedSan: 'Kd2',
    playedUci: 'e1d2',
    bestUci: 'a2a7',
    kind: 'missed_win',
    winBefore: 75,
    winAfter: 50,
    drop: 25,
    phase: 'endgame',
    clockSeconds: 30,
    positionKey: 'k',
    structureKey: 's',
    motifs: [],
    bestLine: ['a2a7', 'e8d8', 'b1b8'],
    ...over,
  };
}

function game(): Game {
  return {
    id: 'chesscom:1',
    platform: 'chesscom',
    account: 'tester',
    platformGameId: '1',
    url: 'https://www.chess.com/game/live/1',
    pgn: '1. e4 e5 *',
    playedAt: 1,
    timeControl: '600',
    timeClass: 'rapid',
    color: 'white',
    result: 'win',
    opponent: 'x',
    playerRating: 1200,
    opponentRating: 1200,
    openingEco: null,
  };
}

/** Records one solved attempt at the mistake with `moves` correct moves; returns its XP. */
async function solve(m: StoredMistake, moves: number) {
  const p = puzzleFromMistake(m, 1200, 1200);
  return (await recordAttempt(p, true, 10, false, moves)).xp;
}

const xp = async () => (await loadProgress()).xp;

beforeEach(async () => {
  resetSyncForTests();
  await db.delete();
  await db.open();
  await db.games.put(game());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('historical XP (D-074)', () => {
  it('an attempt records its puzzle: kind, length, help and difficulty', async () => {
    await db.mistakes.put(mistake());
    await solve(mistake(), 2);
    const [a] = await db.attempts.toArray();
    expect(a).toMatchObject({ kind: 'missed_win', moves: 2, usedHelp: false });
    expect(a!.length).toBeGreaterThanOrEqual(1);
    expect(typeof a!.puzzleRating).toBe('number');
  });

  it('keeps its XP after its mistake is removed', async () => {
    await db.mistakes.put(mistake());
    const earned = await solve(mistake(), 2);
    const before = await xp();
    expect(before).toBe(earned);
    await db.mistakes.clear();
    expect(await xp()).toBe(before);
  });

  it('keeps its XP after a reanalysis changes the mistake', async () => {
    await db.mistakes.put(mistake());
    await solve(mistake(), 2);
    const before = await xp();
    await db.mistakes.put(mistake({ kind: 'mistake', bestLine: undefined }));
    expect(await xp()).toBe(before);
  });

  it('an old unstamped attempt is stamped before a reanalysis removes its mistake', async () => {
    await db.mistakes.put(mistake());
    // Saved before D-074: no stamps.
    await db.attempts.add({
      puzzleId: 'chesscom:1:0',
      solved: true,
      secondsTaken: 9,
      attemptedAt: 5,
    });
    const before = await xp();
    // A reanalysis that finds no mistakes (a quiet engine) removes the old one.
    const quiet: WorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage(cmd: string) {
        const reply = (data: string) =>
          setTimeout(() => this.onmessage?.({ data } as MessageEvent));
        if (cmd === 'uci') reply('uciok');
        else if (cmd === 'isready') reply('readyok');
        else if (cmd.startsWith('go')) {
          reply('info depth 14 score cp 0 pv e2e4');
          reply('bestmove e2e4');
        }
      },
      terminate() {},
    };
    const engine = new Engine({ createWorker: () => quiet });
    await engine.whenReady();
    await analyzeGame(engine, game());
    engine.terminate();
    expect(await db.mistakes.count()).toBe(0);
    expect((await db.attempts.toArray())[0]).toMatchObject({ kind: 'missed_win' });
    expect(await xp()).toBe(before);
    // The stamp is queued, so the server gets it too.
    const queued = (await db.syncQueue.toArray()).filter((i) => i.kind === 'attempt');
    expect(queued.map((i) => (i.payload as { kind?: string }).kind)).toEqual(['missed_win']);
  });

  it('an archived mistake (gone here, kept on the server) does not change XP', async () => {
    await db.mistakes.put(mistake());
    await solve(mistake(), 3);
    const before = await xp();
    // Archiving on the server means the puzzle is gone from this browser's table.
    await db.mistakes.delete('chesscom:1:0');
    await db.reviews.clear();
    expect(await xp()).toBe(before);
  });

  it('a backup export and import keeps the XP', async () => {
    await db.mistakes.put(mistake());
    await solve(mistake(), 2);
    const before = await xp();
    const file = JSON.stringify(await buildBackup());
    await db.delete();
    await db.open();
    // The new browser has no mistakes at all: only the attempts' own stamps count.
    const parsed = await parseBackup(file);
    parsed.backup.mistakes = [];
    await applyImport(parsed.backup, 'add');
    expect(await xp()).toBe(before);
  });

  it('a restore on a new device keeps the XP, from the server copy of the stamps', async () => {
    await db.mistakes.put(mistake());
    await solve(mistake(), 2);
    const before = await xp();
    const [a] = await db.attempts.toArray();
    const { id: _id, ...sent } = a!;
    await db.delete();
    await db.open();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          accounts: [],
          // The puzzle was archived on the server: no mistakes come back.
          mistakes: [],
          reviews: [],
          attempts: [sent],
          settings: { dailyGoal: 5 },
          cursor: 'c',
          more: false,
        }),
      ),
    );
    await syncNow();
    expect(await xp()).toBe(before);
  });

  it('old attempts without any stamps still count, with the documented fallback', async () => {
    await db.attempts.add({
      puzzleId: 'chesscom:7:3',
      solved: true,
      secondsTaken: 9,
      attemptedAt: 5,
    });
    // Nothing is known about chesscom:7:3: a one-move mistake, first try, 2 x 10.
    expect(await xp()).toBe(20);
  });

  it('only the first attempt at a puzzle earns the first-try bonus', async () => {
    await db.mistakes.put(mistake());
    const first = await solve(mistake(), 1);
    const second = await solve(mistake(), 1);
    const third = await solve(mistake(), 1);
    expect(first).toBe(2 * second);
    expect(third).toBe(second);
    expect(await xp()).toBe(first + second + third);
  });

  it('the XP is the same after a full reload of the database', async () => {
    await db.mistakes.put(mistake());
    await solve(mistake(), 2);
    await solve(mistake(), 1);
    const before = await xp();
    db.close();
    await db.open();
    expect(await xp()).toBe(before);
  });
});

describe('database upgrade to version 7 (D-074)', () => {
  it('stamps old attempts whose mistake still exists, and leaves the others alone', async () => {
    db.close();
    await Dexie.delete('movetrace');
    const old = new Dexie('movetrace');
    old.version(6).stores({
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
    });
    await old.open();
    await old.table('mistakes').put(mistake({ kind: 'blunder' }));
    await old.table('attempts').bulkAdd([
      { puzzleId: 'chesscom:1:0', solved: true, secondsTaken: 9, attemptedAt: 5 },
      { puzzleId: 'chesscom:9:9', solved: true, secondsTaken: 9, attemptedAt: 6 },
    ]);
    old.close();
    await db.open();
    const [kept, orphan] = await db.attempts.orderBy('attemptedAt').toArray();
    expect(kept).toMatchObject({ kind: 'blunder' });
    expect(kept!.length).toBeGreaterThanOrEqual(1);
    expect(orphan!.kind).toBeUndefined();
    expect(orphan!.length).toBeUndefined();
  });
});
