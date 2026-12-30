import { beforeEach, describe, expect, it } from 'vitest';
import { db, type StoredMistake } from '../src/data/db';
import {
  applyImport,
  BackupError,
  buildBackup,
  parseBackup,
  planImport,
  type Backup,
} from '../src/settings/backup';
import { MAX_BACKUP_BYTES } from '../src/settings/backup-schema';
import { resetSyncForTests } from '../src/account/sync';
import { loadGameRows } from '../src/progress/stats';
import { pliesFromPgn, positionKey, type Game, type Rating } from '@movetrace/core';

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
    playedSan: 'e4',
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
    expect(b.version).toBe(4);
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
    expect((await parseBackup(JSON.stringify(b))).backup).toEqual(b);
  });
});

describe('checking a file', () => {
  const valid = (): Backup => ({
    format: 'movetrace-backup',
    version: 2,
    exportedAt: 1,
    accounts: [],
    games: [game('1')],
    analyses: [],
    mistakes: [],
    attempts: [],
    reviews: [],
    settings: [],
  });

  const parse = (b: unknown) => parseBackup(JSON.stringify(b));
  type Loose = Record<string, unknown>;

  it('refuses text that is not JSON', async () => {
    await expect(parseBackup('not json')).rejects.toThrow(BackupError);
  });

  it('refuses JSON from somewhere else', async () => {
    await expect(parseBackup('{"games": []}')).rejects.toThrow(/not a Movetrace backup/);
  });

  it('refuses a newer version it cannot read', async () => {
    await expect(parse({ ...valid(), version: 5 })).rejects.toThrow(/version 5/);
  });

  it('reads a version 1 backup (before attempts had moves)', async () => {
    const r = await parse({ ...valid(), version: 1 });
    expect(r.backup.version).toBe(4);
    expect(r.backup.games).toHaveLength(1);
  });

  it('names the damaged row', async () => {
    const b = valid();
    (b.games[0] as unknown as Loose).result = 'maybe';
    await expect(parse(b)).rejects.toThrow('Row 1 of "games" is damaged: "result"');
  });

  it('treats a missing table as empty', async () => {
    const { analyses: _a, ...rest } = valid();
    expect((await parse(rest)).backup.analyses).toEqual([]);
  });

  describe('nested records (D-062)', () => {
    it('refuses a mistake with a bad move, motif or phase', async () => {
      for (const [field, value] of [
        ['bestUci', 'z9z9'],
        ['motifs', ['fork', 'telepathy']],
        ['phase', 'lunch'],
        ['fenBefore', 'not a fen'],
        ['bestLine', ['e2e4', 42]],
        ['winBefore', 140],
      ] as const) {
        const b = valid();
        b.mistakes = [{ ...mistake('chesscom:1'), [field]: value }];
        await expect(parse(b), field).rejects.toThrow(`"${field}"`);
      }
    });

    it('refuses an analysis with a broken engine score or line', async () => {
      const good = { eval: { cp: 20 }, bestUci: 'e2e4', pv: ['e2e4', 'e7e5'] };
      const analysis = (positions: unknown[]) => ({
        gameId: 'chesscom:1',
        depth: 14,
        positions,
        analyzedAt: 1,
        ms: 10,
      });
      const b = valid();
      b.analyses = [analysis([good, { ...good, bestUci: null }])] as never;
      expect((await parse(b)).backup.analyses).toHaveLength(1);
      for (const bad of [
        { ...good, eval: { cp: 20, mate: 3 } },
        { ...good, eval: {} },
        { ...good, eval: { cp: 'lots' } },
        { ...good, pv: 'e2e4' },
        'position',
      ]) {
        b.analyses = [analysis([good, bad])] as never;
        await expect(parse(b)).rejects.toThrow('"positions" item 2');
      }
    });

    it('refuses bad attempts and review schedules', async () => {
      const attempt = { puzzleId: 'chesscom:1:10', solved: true, secondsTaken: 4, attemptedAt: 9 };
      const reviewRow = {
        puzzleId: 'chesscom:1:10',
        dueAt: 1,
        intervalDays: 1,
        ease: 2.5,
        successStreak: 0,
        retired: false,
      };
      for (const [table, row] of [
        ['attempts', { ...attempt, solved: 'yes' }],
        ['attempts', { ...attempt, moves: -2 }],
        ['attempts', { ...attempt, puzzleId: 'lichess:1:10' }],
        ['reviews', { ...reviewRow, ease: 99 }],
        ['reviews', { ...reviewRow, dueAt: -5 }],
      ] as const) {
        await expect(parse({ ...valid(), [table]: [row] })).rejects.toThrow(`of "${table}"`);
      }
    });
  });

  describe('settings (D-062)', () => {
    const withSetting = (key: string, value: unknown) => ({
      ...valid(),
      settings: [{ key, value }],
    });

    it('refuses an engine count that would start too many workers', async () => {
      for (const n of [0, 64, 1e9, 2.5, -1, '8'])
        await expect(parse(withSetting('engineCores', n))).rejects.toThrow('"engineCores"');
      expect((await parse(withSetting('engineCores', 4))).backup.settings).toHaveLength(1);
    });

    it('refuses a daily goal or puzzle rating out of range', async () => {
      await expect(parse(withSetting('dailyGoal', 7))).rejects.toThrow('"dailyGoal"');
      await expect(
        parse(withSetting('puzzleRating', { rating: 99999, rd: 50, vol: 0.06, games: 1 })),
      ).rejects.toThrow('"puzzleRating"');
      await expect(parse(withSetting('puzzleRating', 'high'))).rejects.toThrow('"puzzleRating"');
    });

    it('takes the Lichess practice, and refuses a damaged one', async () => {
      const rating = { rating: 1500, rd: 90, vol: 0.06, games: 3 };
      const ok = { rating, done: { aB3xY: { at: 5, solved: true } } };
      const r = await parse(withSetting('lichessPractice', ok));
      expect(r.backup.settings[0]!.value).toEqual(ok);
      for (const bad of [
        'x',
        { rating },
        { rating: { rating: 1 }, done: {} },
        { rating, done: { '<b>': { at: 5, solved: true } } },
        { rating, done: { aB3xY: { at: 5 } } },
      ])
        await expect(parse(withSetting('lichessPractice', bad))).rejects.toThrow(
          '"lichessPractice"',
        );
    });

    it('takes the games won back, and refuses a damaged one (D-525)', async () => {
      const ok = { 'chesscom:5': { at: 5, clean: true }, 'chesscom:6': { at: 0, clean: true } };
      const r = await parse(withSetting('winBacks', ok));
      expect(r.backup.settings[0]!.value).toEqual(ok);
      for (const bad of [
        'x',
        { '<b>': { at: 5, clean: true } },
        { 'chesscom:5': { at: 'today', clean: true } },
        { 'chesscom:5': { at: 5 } },
      ])
        await expect(parse(withSetting('winBacks', bad))).rejects.toThrow('"winBacks"');
    });

    it('leaves out unknown and device-only settings, and says so', async () => {
      const b = valid();
      b.settings = [
        { key: 'favouriteColor', value: 'green' },
        { key: 'syncSignedIn', value: true },
        { key: 'dailyGoal', value: 5 },
      ];
      const r = await parse(b);
      expect(r.backup.settings.map((x) => x.key)).toEqual(['dailyGoal']);
      expect(r.ignoredSettings).toEqual(['favouriteColor']);
    });
  });

  describe('keys and references (D-062)', () => {
    it('refuses a game listed twice', async () => {
      await expect(parse({ ...valid(), games: [game('1'), game('1')] })).rejects.toThrow(
        'repeats "chesscom:1"',
      );
    });

    it('imports an attempt listed twice only once', async () => {
      const a = { puzzleId: 'chesscom:1:10', solved: true, secondsTaken: 4, attemptedAt: 9 };
      const r = await parse({ ...valid(), attempts: [a, a, { ...a, attemptedAt: 10 }] });
      expect(r.backup.attempts).toHaveLength(2);
      expect(r.duplicateAttempts).toBe(1);
      await applyImport(r.backup, 'add');
      await applyImport(r.backup, 'replace');
      expect(await db.attempts.count()).toBe(2);
    });

    it('refuses ids that do not match their parts', async () => {
      await expect(
        parse({ ...valid(), games: [{ ...game('1'), id: 'chesscom:2' }] }),
      ).rejects.toThrow('wrong id');
      await expect(
        parse({ ...valid(), mistakes: [{ ...mistake('chesscom:1'), id: 'chesscom:1:11' }] }),
      ).rejects.toThrow('does not match');
    });

    it('refuses an analysis whose game is neither in the file nor here', async () => {
      const analysis = { gameId: 'chesscom:9', depth: 14, positions: [], analyzedAt: 1, ms: 1 };
      await expect(parse({ ...valid(), analyses: [analysis] })).rejects.toThrow('chesscom:9');
      await db.games.put(game('9'));
      expect((await parse({ ...valid(), analyses: [analysis] })).backup.analyses).toHaveLength(1);
    });

    it('accepts mistakes whose game was never imported (restored from the server)', async () => {
      const r = await parse({ ...valid(), mistakes: [mistake('chesscom:77')] });
      expect(r.backup.mistakes).toHaveLength(1);
    });
  });

  describe('size (D-062)', () => {
    it('refuses more rows than any real player has', async () => {
      const many = Array.from({ length: 51 }, (_, i) => ({
        id: `chesscom:u${i}`,
        platform: 'chesscom',
        username: `u${i}`,
        lastImportedAt: null,
      }));
      await expect(parse({ ...valid(), accounts: many })).rejects.toThrow('at most 50');
    });

    it('refuses text longer than the size limit before parsing it', async () => {
      const huge = { length: MAX_BACKUP_BYTES + 1 } as unknown as string;
      await expect(parseBackup(huge)).rejects.toThrow('too big');
    });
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

  it('replacing a game with different moves clears its cached keys and review (D-061)', async () => {
    await seed();
    await db.gameKeys.bulkPut([
      { gameId: 'chesscom:1', keys: ['old'] },
      { gameId: 'chesscom:2', keys: ['kept'] },
    ]);
    await db.gameReviews.put({ gameId: 'chesscom:1', analyzedAt: 1, seconds: [] });
    const b = await buildBackup();
    b.games = b.games.map((g) => (g.id === 'chesscom:1' ? { ...g, pgn: '1. d4 d5 *' } : g));
    const r = await applyImport(b, 'replace');
    expect(r.changedGames).toBe(1);
    expect(await db.gameKeys.get('chesscom:1')).toBeUndefined();
    expect(await db.gameReviews.get('chesscom:1')).toBeUndefined();
    expect((await db.gameKeys.get('chesscom:2'))?.keys).toEqual(['kept']);
    expect((await db.games.get('chesscom:1'))?.pgn).toBe('1. d4 d5 *');
  });

  it('queues an imported daily goal for account sync', async () => {
    const b = await buildBackup();
    b.settings = [{ key: 'dailyGoal', value: 20 }];
    await applyImport(b, 'add');
    const queued = (await db.syncQueue.toArray()).filter((i) => i.kind === 'settings');
    expect(queued.map((i) => i.payload)).toEqual([{ dailyGoal: 20 }]);
  });

  it('queues the results in a file, with the rating as it is saved here (D-629)', async () => {
    const drills = { 'white|8/8/8/8/8/8/8/K6k w - -': { clean: 1, rounds: 1, lastAt: 5 } };
    const b = await buildBackup();
    b.settings = [
      { key: 'drills', value: drills },
      // From before D-058: the import moves it to the scale of today (D-075).
      { key: 'puzzleRating', value: { rating: 1500, rd: 90, vol: 0.06, games: 3 } },
      { key: 'engineCores', value: 2 },
    ];
    await applyImport(b, 'add');
    const puzzles = (await db.settings.get('puzzleRating'))!.value as Rating;
    expect(puzzles.migration).toBeDefined();
    const queued = (await db.syncQueue.toArray()).filter((i) => i.kind === 'result');
    expect(queued.map((i) => i.payload)).toMatchObject([{ drills, ratings: { puzzles } }]);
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
    expect(kinds).toEqual(['attempt', 'game', 'game', 'review', 'settings']);
  });
});

describe('import: a game whose moves changed (stale analysis)', () => {
  const PGN_A = '1. e4 e5 *';
  const PGN_B = '1. d4 d5 *';
  const analysis = (gameId: string, analyzedAt: number) => ({
    gameId,
    depth: 14,
    positions: [{ eval: { cp: 20 }, bestUci: 'e2e4', pv: [] }],
    analyzedAt,
    ms: 1,
  });
  const at = (gameId: string, ply: number, fenBefore?: string): StoredMistake => ({
    ...mistake(gameId),
    id: `${gameId}:${ply}`,
    ply,
    ...(fenBefore ? { fenBefore } : {}),
  });
  const OTHER_FEN = 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1';

  /** Here: game 1 with PGN A, analyzed, two mistakes, attempts and reviews on both. */
  async function seedA() {
    await db.games.put({ ...game('1'), pgn: PGN_A });
    await db.analyses.put(analysis('chesscom:1', 1) as never);
    await db.mistakes.bulkPut([at('chesscom:1', 10), at('chesscom:1', 12)]);
    await db.attempts.bulkAdd([
      { puzzleId: 'chesscom:1:10', solved: true, secondsTaken: 5, attemptedAt: 100, moves: 1 },
      { puzzleId: 'chesscom:1:12', solved: false, secondsTaken: 5, attemptedAt: 200, moves: 0 },
    ]);
    for (const id of ['chesscom:1:10', 'chesscom:1:12'])
      await db.reviews.put({
        puzzleId: id,
        dueAt: 1,
        intervalDays: 3,
        ease: 2.5,
        successStreak: 2,
        retired: false,
      });
  }

  /** A file with game 1 on PGN B and whatever derived rows the test gives it. */
  function fileB(extra: Partial<Backup> = {}): Backup {
    return {
      format: 'movetrace-backup',
      version: 2,
      exportedAt: 1,
      accounts: [],
      games: [{ ...game('1'), pgn: PGN_B }],
      analyses: [],
      mistakes: [],
      attempts: [],
      reviews: [],
      settings: [],
      ...extra,
    };
  }

  it('replace, no analysis in the file: the game becomes unanalyzed, old mistakes go', async () => {
    await seedA();
    const r = await applyImport(fileB(), 'replace');
    expect(r.changedGames).toBe(1);
    expect((await db.games.get('chesscom:1'))?.pgn).toBe(PGN_B);
    expect(await db.analyses.get('chesscom:1')).toBeUndefined();
    expect(await db.mistakes.where('gameId').equals('chesscom:1').count()).toBe(0);
  });

  it('replace, fresh analysis in the file: the file analysis and mistakes replace the old', async () => {
    await seedA();
    await applyImport(
      fileB({
        analyses: [analysis('chesscom:1', 99)] as never,
        mistakes: [at('chesscom:1', 6, OTHER_FEN)],
      }),
      'replace',
    );
    expect((await db.analyses.get('chesscom:1'))?.analyzedAt).toBe(99);
    const ids = (await db.mistakes.where('gameId').equals('chesscom:1').primaryKeys()).sort();
    expect(ids).toEqual(['chesscom:1:6']);
  });

  it('replace, fewer mistakes in the file: none of the old ones survive', async () => {
    await seedA();
    await applyImport(
      fileB({
        analyses: [analysis('chesscom:1', 99)] as never,
        mistakes: [at('chesscom:1', 12, OTHER_FEN)],
      }),
      'replace',
    );
    const left = await db.mistakes.where('gameId').equals('chesscom:1').toArray();
    expect(left.map((m) => m.id)).toEqual(['chesscom:1:12']);
    expect(left[0]!.fenBefore).toBe(OTHER_FEN);
  });

  it('replace, zero mistakes in the file: no old mistake is kept', async () => {
    await seedA();
    await applyImport(fileB({ analyses: [analysis('chesscom:1', 99)] as never }), 'replace');
    expect(await db.mistakes.where('gameId').equals('chesscom:1').count()).toBe(0);
    expect(await db.analyses.get('chesscom:1')).toBeDefined();
  });

  it('replace keeps every attempt; a review stays unless its id now means another position', async () => {
    await seedA();
    await applyImport(
      fileB({
        analyses: [analysis('chesscom:1', 99)] as never,
        // Ply 10 is the same position as before; ply 12 is now a different one.
        mistakes: [at('chesscom:1', 10), at('chesscom:1', 12, OTHER_FEN)],
      }),
      'replace',
    );
    expect(await db.attempts.count()).toBe(2);
    expect((await db.reviews.get('chesscom:1:10'))?.successStreak).toBe(2);
    expect(await db.reviews.get('chesscom:1:12')).toBeUndefined();
  });

  it('replace takes the review the file brings for a changed puzzle', async () => {
    await seedA();
    await applyImport(
      fileB({
        analyses: [analysis('chesscom:1', 99)] as never,
        mistakes: [at('chesscom:1', 12, OTHER_FEN)],
        reviews: [
          {
            puzzleId: 'chesscom:1:12',
            dueAt: 5,
            intervalDays: 1,
            ease: 2,
            successStreak: 7,
            retired: false,
          },
        ],
      }),
      'replace',
    );
    expect((await db.reviews.get('chesscom:1:12'))?.successStreak).toBe(7);
  });

  it('replace, no analysis: an old review of a puzzle that is gone is kept as history', async () => {
    await seedA();
    await applyImport(fileB(), 'replace');
    expect(await db.reviews.count()).toBe(2);
    expect(await db.attempts.count()).toBe(2);
  });

  it('replace tells the server that the old mistakes are gone', async () => {
    await seedA();
    await applyImport(fileB(), 'replace');
    const games = (await db.syncQueue.toArray()).filter((i) => i.kind === 'game');
    expect(games.map((i) => i.payload)).toEqual([{ gameId: 'chesscom:1', mistakesComplete: true }]);
  });

  it('add keeps the game here and ignores the file analysis, mistakes and reviews made from other moves', async () => {
    await db.games.put({ ...game('1'), pgn: PGN_A });
    await applyImport(
      fileB({
        analyses: [analysis('chesscom:1', 99)] as never,
        mistakes: [at('chesscom:1', 6, OTHER_FEN)],
        reviews: [
          {
            puzzleId: 'chesscom:1:6',
            dueAt: 5,
            intervalDays: 1,
            ease: 2,
            successStreak: 7,
            retired: false,
          },
        ],
        attempts: [{ puzzleId: 'chesscom:1:6', solved: true, secondsTaken: 4, attemptedAt: 300 }],
      }),
      'add',
    );
    expect((await db.games.get('chesscom:1'))?.pgn).toBe(PGN_A);
    expect(await db.analyses.get('chesscom:1')).toBeUndefined();
    expect(await db.mistakes.count()).toBe(0);
    expect(await db.reviews.count()).toBe(0);
    // Attempts are the learning history: they are kept.
    expect(await db.attempts.count()).toBe(1);
  });

  it('add with a changed game keeps the analysis and mistakes that are here', async () => {
    await seedA();
    await applyImport(
      fileB({ analyses: [analysis('chesscom:1', 99)] as never, mistakes: [] }),
      'add',
    );
    expect((await db.analyses.get('chesscom:1'))?.analyzedAt).toBe(1);
    expect(await db.mistakes.count()).toBe(2);
  });

  it('unchanged moves, replace without analysis in the file: the analysis here stays', async () => {
    await seedA();
    const file = fileB();
    file.games[0]!.pgn = PGN_A;
    const r = await applyImport(file, 'replace');
    expect(r.changedGames).toBe(0);
    expect(await db.analyses.get('chesscom:1')).toBeDefined();
    expect(await db.mistakes.count()).toBe(2);
  });

  it('unchanged moves, replace with an analysis in the file: its mistakes become the set', async () => {
    await seedA();
    const file = fileB({
      analyses: [analysis('chesscom:1', 99)] as never,
      mistakes: [at('chesscom:1', 10)],
    });
    file.games[0]!.pgn = PGN_A;
    await applyImport(file, 'replace');
    expect((await db.analyses.get('chesscom:1'))?.analyzedAt).toBe(99);
    expect(await db.mistakes.where('gameId').equals('chesscom:1').primaryKeys()).toEqual([
      'chesscom:1:10',
    ]);
    expect(await db.reviews.count()).toBe(2);
  });

  it('a failed write leaves everything as it was (one transaction)', async () => {
    await seedA();
    const file = fileB({ analyses: [analysis('chesscom:1', 99)] as never });
    file.attempts = [{ puzzleId: 'chesscom:1:6', solved: true, secondsTaken: 1, attemptedAt: 9 }];
    // The attempts write comes after the deletes: make it fail inside the transaction.
    const fail = () => {
      throw new Error('disk full');
    };
    db.attempts.hook('creating', fail);
    try {
      await expect(applyImport(file, 'replace')).rejects.toThrow('disk full');
    } finally {
      db.attempts.hook('creating').unsubscribe(fail);
    }
    expect((await db.games.get('chesscom:1'))?.pgn).toBe(PGN_A);
    expect((await db.analyses.get('chesscom:1'))?.analyzedAt).toBe(1);
    expect(await db.mistakes.count()).toBe(2);
  });
});

describe('a backup from before the analysis rules changed', () => {
  // The knights go out and back twice, so the start position comes back.
  const PGN = [
    '1. e4 {[%clk 0:09:50]} 1... e5 {[%clk 0:09:55]}',
    '2. Nf3 {[%clk 0:09:40]} 2... Nf6 {[%clk 0:09:45]}',
    '3. Ng1 {[%clk 0:09:00]} 3... Ng8 {[%clk 0:09:30]}',
    '4. Nf3 {[%clk 0:08:50]} 4... Nf6 {[%clk 0:09:20]}',
    '5. Ng1 {[%clk 0:08:40]} 5... Ng8 {[%clk 0:09:10]} 1/2-1/2',
  ].join(' ');
  const plies = pliesFromPgn(PGN);
  /** What the app wrote at first: no clockBefore, no move history, no stamps on attempts. */
  const old = (version: number) => ({
    format: 'movetrace-backup',
    version,
    exportedAt: 1,
    accounts: [
      {
        id: 'chesscom:tester',
        platform: 'chesscom',
        username: 'tester',
        addedAt: 1,
        lastImportedAt: 1,
      },
    ],
    games: [{ ...game('1'), pgn: PGN }],
    analyses: [
      {
        gameId: 'chesscom:1',
        depth: 14,
        positions: [...plies, null].map(() => ({ eval: { cp: 20 }, bestUci: 'd2d4', pv: [] })),
        // Each its own time: the app knows an analysis it has read by it (D-532).
        analyzedAt: version,
        ms: 1,
      },
    ],
    mistakes: [
      {
        ...mistake('chesscom:1'),
        id: 'chesscom:1:4',
        ply: 4,
        fenBefore: plies[4]!.fenBefore,
        positionKey: positionKey(plies[4]!.fenBefore),
        clockSeconds: 540,
      },
    ],
    attempts: [{ puzzleId: 'chesscom:1:4', solved: true, secondsTaken: 9, attemptedAt: 5 }],
    reviews: [
      {
        puzzleId: 'chesscom:1:4',
        dueAt: 100,
        intervalDays: 1,
        ease: 2.5,
        successStreak: 1,
        retired: false,
      },
    ],
    settings: [{ key: 'dailyGoal', value: 10 }],
  });

  it.each([1, 2, 3])('version %i: restores all of it and fills in what is missing', async (v) => {
    // This browser is up to date: its own one-time repair is done, so the restore must do it.
    await db.settings.put({ key: 'viewsSettled', value: true });
    const { backup } = await parseBackup(JSON.stringify(old(v)));
    await applyImport(backup, 'add');

    const m = (await db.mistakes.get('chesscom:1:4'))!;
    expect(m.clockBefore).toBe(580); // after White's move before, not after this one
    expect(m.drop).toBe(30); // the old judgement stays until the game is analyzed again
    expect(await db.reviews.get('chesscom:1:4')).toMatchObject({ successStreak: 1 });
    expect(await db.attempts.toArray()).toMatchObject([{ solved: true, kind: 'blunder' }]);
    const queued = (await db.syncQueue.toArray()).map((i) => i.kind);
    expect(queued).toEqual(expect.arrayContaining(['game', 'attempt', 'review', 'settings']));

    const again = async () => (await loadGameRows()).filter((r) => r.recheck).map((r) => r.game.id);
    expect(await again()).toEqual([]);
    // The app reads the positions later. Then it offers a new analysis: the game repeats moves.
    await db.gameKeys.put({
      gameId: 'chesscom:1',
      keys: plies.map((p) => positionKey(p.fenBefore)),
    });
    expect(await again()).toEqual(['chesscom:1']);
  });

  it('a second restore of the same file adds nothing', async () => {
    const restore = async () =>
      applyImport((await parseBackup(JSON.stringify(old(1)))).backup, 'add');
    await restore();
    expect(await restore()).toMatchObject({ games: 0, attempts: 0, reviews: 0 });
    expect(await db.mistakes.count()).toBe(1);
  });

  it('"add" keeps a newer analysis that is here', async () => {
    const newer = { ...old(3).analyses[0]!, analyzedAt: 50, history: true };
    await db.games.put({ ...game('1'), pgn: PGN });
    await db.analyses.put(newer as never);
    await applyImport((await parseBackup(JSON.stringify(old(3)))).backup, 'add');
    expect(await db.analyses.get('chesscom:1')).toMatchObject({ analyzedAt: 50, history: true });
  });
});
