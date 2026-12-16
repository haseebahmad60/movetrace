import { beforeEach, describe, expect, it } from 'vitest';
import type { Game } from '@movetrace/core';
import { db, type StoredMistake } from '../src/db';
import {
  applyImport,
  BackupError,
  buildBackup,
  parseBackup,
  planImport,
  type Backup,
} from '../src/backup';
import { resetSyncForTests } from '../src/sync';

function game(id: string): Game {
  return {
    id: `chesscom:${id}`,
    platform: 'chesscom',
    platformGameId: id,
    account: 'tester',
    url: `https://www.chess.com/game/live/${id}`,
    pgn: '1. e4 e5 *',
    playedAt: 1_700_000_000_000,
    timeClass: 'rapid',
    timeControl: '600',
    color: 'white',
    result: 'win',
    opponent: 'someone',
    playerRating: 1500,
    opponentRating: 1500,
    openingEco: null,
  };
}

function mistake(gameId: string): StoredMistake {
  return {
    id: `${gameId}:10`,
    gameId,
    ply: 10,
    fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    positionKey: 'k',
    structureKey: 's',
    playedUci: 'e2e4',
    bestUci: 'd2d4',
    kind: 'blunder',
    drop: 30,
    winBefore: 50,
    winAfter: 20,
    phase: 'opening',
    clockSeconds: null,
    motifs: [],
  } as unknown as StoredMistake;
}

beforeEach(async () => {
  resetSyncForTests();
  await db.delete();
  await db.open();
});

async function seed() {
  await db.games.bulkPut([game('1'), game('2')]);
  await db.mistakes.put(mistake('chesscom:1'));
  await db.attempts.add({
    puzzleId: 'chesscom:1:10',
    solved: true,
    secondsTaken: 9,
    attemptedAt: 5,
  });
  await db.reviews.put({
    puzzleId: 'chesscom:1:10',
    dueAt: 100,
    intervalDays: 1,
    ease: 2.5,
    successStreak: 1,
    retired: false,
  });
  await db.settings.bulkPut([
    { key: 'dailyGoal', value: 10 },
    { key: 'syncSignedIn', value: true },
  ]);
}

describe('export', () => {
  it('writes every table with a format and version, without device-only settings', async () => {
    await seed();
    const b = await buildBackup(42);
    expect(b.format).toBe('movetrace-backup');
    expect(b.version).toBe(1);
    expect(b.exportedAt).toBe(42);
    expect(b.games).toHaveLength(2);
    expect(b.mistakes).toHaveLength(1);
    expect(b.attempts).toEqual([
      { puzzleId: 'chesscom:1:10', solved: true, secondsTaken: 9, attemptedAt: 5 },
    ]);
    expect(b.settings.map((s) => s.key)).toEqual(['dailyGoal']);
  });

  it('round-trips through JSON', async () => {
    await seed();
    const b = await buildBackup(42);
    expect(parseBackup(JSON.stringify(b))).toEqual(b);
  });
});

describe('checking a file', () => {
  const valid = (): Backup => ({
    format: 'movetrace-backup',
    version: 1,
    exportedAt: 1,
    accounts: [],
    games: [game('1')],
    analyses: [],
    mistakes: [],
    attempts: [],
    reviews: [],
    settings: [],
  });

  it('refuses text that is not JSON', () => {
    expect(() => parseBackup('not json')).toThrow(BackupError);
  });

  it('refuses JSON from somewhere else', () => {
    expect(() => parseBackup('{"games": []}')).toThrow(/not a Movetrace backup/);
  });

  it('refuses a newer version it cannot read', () => {
    expect(() => parseBackup(JSON.stringify({ ...valid(), version: 2 }))).toThrow(/version 2/);
  });

  it('names the damaged row', () => {
    const b = valid();
    (b.games[0] as unknown as Record<string, unknown>).result = 'maybe';
    expect(() => parseBackup(JSON.stringify(b))).toThrow('Row 1 of "games" is damaged');
  });

  it('treats a missing table as empty', () => {
    const { analyses: _a, ...rest } = valid();
    expect(parseBackup(JSON.stringify(rest)).analyses).toEqual([]);
  });
});

describe('import', () => {
  it('plans before writing: what is new and what is already here', async () => {
    await seed();
    const b = await buildBackup();
    b.games.push(game('3'));
    const plan = await planImport(b);
    expect(plan.games).toEqual({ added: 1, existing: 2 });
    expect(plan.attempts).toEqual({ added: 0, existing: 1 });
    expect(await db.games.count()).toBe(2);
  });

  it('"add" never overwrites what is here and never duplicates attempts', async () => {
    await seed();
    const b = await buildBackup();
    b.games = b.games.map((g) => ({ ...g, opponent: 'changed' }));
    b.games.push(game('3'));
    b.reviews[0] = { ...b.reviews[0]!, successStreak: 9 };
    const result = await applyImport(b, 'add');
    expect(result.games).toBe(1);
    expect((await db.games.get('chesscom:1'))?.opponent).toBe('someone');
    expect(await db.games.count()).toBe(3);
    expect(await db.attempts.count()).toBe(1);
    expect((await db.reviews.get('chesscom:1:10'))?.successStreak).toBe(1);
  });

  it('"replace" overwrites matching rows but still adds each attempt once', async () => {
    await seed();
    const b = await buildBackup();
    b.games = b.games.map((g) => ({ ...g, opponent: 'changed' }));
    b.reviews[0] = { ...b.reviews[0]!, successStreak: 9 };
    await applyImport(b, 'replace');
    expect((await db.games.get('chesscom:1'))?.opponent).toBe('changed');
    expect((await db.reviews.get('chesscom:1:10'))?.successStreak).toBe(9);
    expect(await db.attempts.count()).toBe(1);
  });

  it('into an empty browser: restores everything and queues it for sync', async () => {
    await seed();
    const b = await buildBackup();
    await db.delete();
    await db.open();
    await applyImport(b, 'add');
    expect(await db.games.count()).toBe(2);
    expect(await db.mistakes.count()).toBe(1);
    expect(await db.attempts.count()).toBe(1);
    expect((await db.settings.get('dailyGoal'))?.value).toBe(10);
    expect(await db.settings.get('syncSignedIn')).toBeUndefined();
    const kinds = (await db.syncQueue.toArray()).map((i) => i.kind).sort();
    expect(kinds).toEqual(['attempt', 'game', 'game', 'review']);
  });
});
