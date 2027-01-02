import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newReviewState, type Game } from '@movetrace/core';
import { db, type StoredMistake } from '../src/data/db';
import { resetDejaVuCache, setKeysWorkerFactory, type KeysWorker } from '../src/dejavu/dejavu';
import type { Engine } from '../src/engine/engine';
import { checkOldPuzzles } from '../src/engine/puzzle-check';
import { JOBS } from '../src/data/heavy-jobs';
import { replayKeys } from '../src/data/keys';
import { loadPuzzleQueue, nextReview, type PuzzleShow } from '../src/puzzles/puzzle-queue';
import { recordAttempt } from '../src/puzzles/puzzles';
import { findRepeated, lastRepeated } from '../src/dejavu/repeated';
import { forgetScopeAccount, setScopeAccount } from '../src/data/scope';
import { skipPuzzle } from '../src/puzzles/skips';
import { loadHomeStart } from '../src/progress/stats';
import { resetSyncForTests } from '../src/account/sync';

const START = '4k3/8/8/8/8/8/R7/1R2K3 w - - 0 1';

/** Another board for every number, so that no two of them count as the same puzzle (D-654). */
function boardOf(n: number): string {
  const row = (digit: number) => {
    const piece = '.pPnNbBQR'[digit % 9]!;
    return digit % 9 ? `2${piece.repeat(5)}1` : '8';
  };
  return `4k3/8/${row(Math.floor(n / 81))}/${row(Math.floor(n / 9))}/${row(n)}/8/R7/1R2K3 w - - 0 1`;
}

function mistake(over: Partial<StoredMistake> = {}): StoredMistake {
  return {
    id: 'chesscom:1:30',
    gameId: 'chesscom:1',
    ply: 30,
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
    positionKey: START.split(' ').slice(0, 4).join(' '),
    structureKey: 's',
    motifs: [],
    ...over,
  };
}

beforeEach(async () => {
  resetSyncForTests();
  resetDejaVuCache();
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('the daily queue (D-081, D-220)', () => {
  const NOW = 1_800_000_000_000;
  const DAY = 86_400_000;

  /** 400 puzzles from 400 games; the first `reviewed` were tried before. */
  async function seed(reviewed: number, dueAt: number) {
    await db.mistakes.bulkAdd(
      Array.from({ length: 400 }, (_, i) =>
        // Reviews are the mildest mistakes, so weight alone would hide them.
        mistake({
          id: `chesscom:${i}:30`,
          gameId: `chesscom:${i}`,
          drop: i < reviewed ? 20 : 60,
          positionKey: `p${i}`,
          fenBefore: boardOf(i),
        }),
      ),
    );
    await db.reviews.bulkAdd(
      Array.from({ length: reviewed }, (_, i) => ({
        ...newReviewState(`chesscom:${i}:30`, NOW - DAY),
        dueAt,
      })),
    );
  }
  const isReview = (id: string, reviewed: number) => Number(id.split(':')[1]) < reviewed;

  it('says when the next puzzle comes back once all are done (D-478)', async () => {
    expect(await nextReview()).toEqual({ puzzles: 0, due: 0, dueAt: null });
    const review = (n: number, over: object) => ({
      ...newReviewState(`chesscom:${n}:30`, NOW),
      ...over,
    });
    await db.mistakes.bulkAdd(
      [1, 2, 3].map((n) =>
        mistake({
          id: `chesscom:${n}:30`,
          gameId: `chesscom:${n}`,
          positionKey: `p${n}`,
          fenBefore: boardOf(n),
        }),
      ),
    );
    await db.reviews.bulkAdd([
      review(1, { dueAt: NOW + 5 * DAY }),
      review(2, { dueAt: NOW + 2 * DAY }),
      review(3, { dueAt: NOW + DAY, retired: true }),
    ]);
    expect(await loadPuzzleQueue('newest', {}, { now: NOW })).toEqual([]);
    expect(await nextReview(NOW)).toEqual({ puzzles: 3, due: 0, dueAt: NOW + 2 * DAY });
    expect((await nextReview(NOW + 2 * DAY)).due).toBe(1);
    await db.reviews.toCollection().modify({ retired: true });
    expect(await nextReview(NOW)).toEqual({ puzzles: 3, due: 0, dueAt: null });
  });

  it('mixes due reviews into a 400-puzzle backlog, one in every third place', async () => {
    await seed(9, NOW - 1);
    const q = await loadPuzzleQueue('newest', {}, { now: NOW });
    expect(q).toHaveLength(300);
    expect(q.slice(0, 27).filter((p) => isReview(p.id, 9))).toHaveLength(9);
    expect(q.slice(0, 2).some((p) => isReview(p.id, 9))).toBe(false);
    expect(q.every((p) => p.tried === isReview(p.id, 9))).toBe(true);
    // Grouped by game: the reviews come first too.
    const g = await loadPuzzleQueue('grouped', {}, { now: NOW });
    expect(g.slice(0, 9).every((p) => isReview(p.id, 9))).toBe(true);
  });

  it('starts with the puzzle the home page shows, once, and only while it waits', async () => {
    await seed(9, NOW - 1);
    const first = (await loadHomeStart(NOW)).next!.id;
    const q = await loadPuzzleQueue('newest', {}, { now: NOW, first });
    expect(q[0]!.id).toBe(first);
    expect(q).toHaveLength(300);
    expect(new Set(q.map((p) => p.id)).size).toBe(300);

    // Solved since: the old address no longer pulls it to the front.
    await db.reviews.put({ ...newReviewState(first, NOW), dueAt: NOW + DAY });
    const later = await loadPuzzleQueue('newest', {}, { now: NOW, first });
    expect(later.some((p) => p.id === first)).toBe(false);
  });

  it('starts with the newest games (D-653)', async () => {
    const game = (i: number, account = 'ann') => ({
      id: `chesscom:${i}`,
      platform: 'chesscom' as const,
      platformGameId: String(i),
      account,
      url: '',
      pgn: '1. e4 e5 *',
      playedAt: i,
      timeControl: '600',
      timeClass: 'rapid' as const,
      color: 'white' as const,
      result: 'loss' as const,
      opponent: 'x',
      playerRating: null,
      opponentRating: null,
      openingEco: null,
    });
    // Game 399 is the newest. The oldest ones cost the most.
    await seed(0, NOW);
    await db.games.bulkAdd(Array.from({ length: 400 }, (_, i) => game(i)));
    await db.mistakes.toCollection().modify((m) => {
      m.drop = Number(m.gameId.split(':')[1]) < 100 ? 90 : 30;
    });
    const n = (p: { id: string }) => Number(p.id.split(':')[1]);
    const load = async (opts = {}) =>
      (await loadPuzzleQueue('newest', {}, { now: NOW, ...opts })).map(n);
    const newest = Array.from({ length: 300 }, (_, i) => 399 - i);
    expect(await load()).toEqual(newest);
    expect((await loadHomeStart(NOW)).next!.id).toBe('chesscom:399:30');
    expect((await loadPuzzleQueue('grouped', {}, { now: NOW })).map(n)).toEqual(newest);
    // "Worst first" means the worst ones, whenever that was.
    expect((await load({ worstFirst: true }))[0]).toBeLessThan(100);
    // An old mistake made again in the last game is shown from that game.
    await db.mistakes.update('chesscom:399:30', { positionKey: 'p5', fenBefore: boardOf(5) });
    expect((await load())[0]).toBe(399);
    // Only the games of the chosen account count: for Ann, game 0 is the newest one.
    await db.games.where('playedAt').above(0).modify({ account: 'bob' });
    await db.mistakes.toCollection().modify((m) => {
      m.account = m.gameId === 'chesscom:0' ? 'ann' : 'bob';
    });
    setScopeAccount('ann');
    expect(await load()).toEqual([0]);
    forgetScopeAccount();
  });

  it('only new puzzles, only repeats, or both (D-652)', async () => {
    await seed(9, NOW - 1);
    const load = (show: PuzzleShow, filter = {}, now = NOW) =>
      loadPuzzleQueue('newest', filter, { now, show });
    expect((await load('new')).some((p) => isReview(p.id, 9))).toBe(false);
    expect((await load('repeats')).map((p) => p.tried)).toEqual(Array(9).fill(true));
    expect((await load('mixed')).filter((p) => p.tried)).toHaveLength(9);
    expect((await load('new', { phase: 'endgame' })).some((p) => p.tried)).toBe(false);
    // All tried: nothing in the open queue, but a picked theme still has its puzzles.
    await db.mistakes.bulkDelete(Array.from({ length: 391 }, (_, i) => `chesscom:${i + 9}:30`));
    expect(await load('new')).toEqual([]);
    expect(await load('new', { phase: 'endgame' })).toHaveLength(9);
    expect((await nextReview(NOW)).due).toBe(9);
  });

  it('shows the most expensive new mistake on the home page, else the most overdue review', async () => {
    await seed(9, NOW - 1);
    await db.reviews.update('chesscom:4:30', { dueAt: NOW - DAY });
    await db.mistakes.update('chesscom:50:30', { drop: 99 });
    expect((await loadHomeStart(NOW)).next!.id).toBe('chesscom:50:30');
    await skipPuzzle('chesscom:50:30', NOW);
    expect((await loadHomeStart(NOW)).next!.id).not.toBe('chesscom:50:30');
    await db.mistakes.bulkDelete(Array.from({ length: 391 }, (_, i) => `chesscom:${i + 9}:30`));
    expect((await loadHomeStart(NOW)).next!.id).toBe('chesscom:4:30');
    await db.mistakes.clear();
    expect((await loadHomeStart(NOW)).next).toBeNull();
  });

  it('leaves out puzzles that are not due yet, except as extra practice at the end', async () => {
    await seed(5, NOW + DAY);
    const daily = await loadPuzzleQueue('newest', {}, { now: NOW });
    expect(daily.some((p) => isReview(p.id, 5))).toBe(false);

    await db.mistakes.bulkDelete(Array.from({ length: 390 }, (_, i) => `chesscom:${i + 10}:30`));
    const practice = await loadPuzzleQueue('newest', { phase: 'endgame' }, { now: NOW });
    expect(practice).toHaveLength(10);
    expect(practice.slice(0, 5).some((p) => isReview(p.id, 5))).toBe(false);
    const worst = await loadPuzzleQueue(
      'newest',
      { phase: 'endgame' },
      { now: NOW, worstFirst: true, limit: 5 },
    );
    expect(worst.some((p) => isReview(p.id, 5))).toBe(false);
  });

  it('shows one position once, also when it was a mistake in several games', async () => {
    await seed(0, NOW);
    await db.mistakes.toCollection().modify((m) => {
      const n = Number(m.gameId.split(':')[1]) % 40;
      m.positionKey = `p${n}`;
      m.fenBefore = boardOf(n);
    });
    const q = await loadPuzzleQueue('newest', {}, { now: NOW });
    expect(q).toHaveLength(40);
    expect((await loadHomeStart(NOW)).waiting).toEqual({ due: 0, fresh: 40 });

    // Solved once: the same position from the other games stays away too.
    await db.reviews.put({ ...newReviewState(q[0]!.id, NOW), dueAt: NOW + DAY });
    expect(await loadPuzzleQueue('newest', {}, { now: NOW })).toHaveLength(39);
  });

  it('moves a skipped puzzle to the end for a day, even with its own address', async () => {
    await seed(0, NOW);
    await db.mistakes.bulkDelete(Array.from({ length: 380 }, (_, i) => `chesscom:${i + 20}:30`));
    const first = 'chesscom:3:30';
    await skipPuzzle(first, NOW);
    const q = await loadPuzzleQueue('newest', {}, { now: NOW, first });
    expect(q).toHaveLength(20);
    expect(q.at(-1)!.id).toBe(first);
    const worst = await loadPuzzleQueue('newest', {}, { now: NOW, worstFirst: true });
    expect(worst.at(-1)!.id).toBe(first);
    const tomorrow = await loadPuzzleQueue('newest', {}, { now: NOW + DAY, first });
    expect(tomorrow[0]!.id).toBe(first);
  });

  it('a practice set leaves out what was tried today, until nothing else is left', async () => {
    await seed(0, Date.now());
    await db.mistakes.bulkDelete(Array.from({ length: 397 }, (_, i) => `chesscom:${i + 3}:30`));
    const load = () => loadPuzzleQueue('newest', { phase: 'endgame' });
    const all = await load();
    expect(all).toHaveLength(3);
    await recordAttempt(all[0]!.build(), true, 5);
    await recordAttempt(all[1]!.build(), false, 5);
    expect((await load()).map((p) => p.id)).toEqual([all[2]!.id]);
    await recordAttempt(all[2]!.build(), true, 5);
    expect(await load()).toHaveLength(3);
  });

  it('a missed puzzle is not back until tomorrow', async () => {
    await seed(0, Date.now());
    const [p] = await loadPuzzleQueue('newest');
    await recordAttempt(p!.build(), false, 5);
    const soon = Date.now() + DAY / 2;
    const again = await loadPuzzleQueue('newest', {}, { now: soon });
    expect(again.some((x) => x.id === p!.id)).toBe(false);
    expect(
      (await loadPuzzleQueue('newest', {}, { now: Date.now() + DAY + 1 }))
        .slice(0, 3)
        .some((x) => x.id === p!.id),
    ).toBe(true);
  });
});

describe('opening the puzzles at once (D-470)', () => {
  /** A keys worker that replays the games right here. */
  let restore = () => {};
  beforeEach(() => {
    restore = setKeysWorkerFactory(() => {
      const w: KeysWorker = {
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        postMessage: (games) =>
          setTimeout(() => w.onmessage?.({ data: replayKeys(games) } as MessageEvent), 0),
        terminate: () => {},
      };
      return w;
    });
  });
  afterEach(() => {
    restore();
    forgetScopeAccount();
  });

  /** Four games with the same opening, and one mistake in each: the same position in three. */
  async function repeatedGames(account = 'tester') {
    const game = (n: number, pgn: string): Game => ({
      id: `chesscom:${n}`,
      platform: 'chesscom',
      account,
      platformGameId: String(n),
      url: '',
      pgn,
      playedAt: n,
      timeControl: '600',
      timeClass: 'rapid',
      color: 'white',
      result: 'loss',
      opponent: 'x',
      playerRating: 1000 + n,
      opponentRating: 1500,
      openingEco: null,
    });
    const same = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Na5 6. Bb5+ c6 *';
    await db.games.bulkPut([1, 2, 3].map((n) => game(n, same)));
    await db.games.put(game(4, '1. a4 a5 2. h4 h5 3. Ra3 Ra6 4. Rh3 Rh6 *'));
    const fens = replayKeys([{ id: 'x', pgn: same }])[0]!.keys;
    await db.mistakes.bulkPut(
      [1, 2, 3, 4].map((n) =>
        mistake({
          id: `chesscom:${n}:10`,
          gameId: `chesscom:${n}`,
          ply: 10,
          positionKey: n < 4 ? fens[10]! : 'elsewhere',
          structureKey: n < 4 ? 'same' : 'another',
          fenBefore: boardOf(n < 4 ? 1 : 4),
        }),
      ),
    );
  }

  it('finds the repeated ones in the worker and keeps the answer for this account', async () => {
    await repeatedGames();
    expect(await lastRepeated()).toEqual([]);
    const ids = await findRepeated();
    expect(ids.sort()).toEqual(['chesscom:1:10', 'chesscom:2:10', 'chesscom:3:10']);
    expect(await lastRepeated()).toEqual(ids);
    setScopeAccount('somebody');
    expect(await lastRepeated()).toEqual([]);
  });

  it('marks them, doubles their weight and finds them with the deja vu filter', async () => {
    await repeatedGames();
    const repeated = new Set(await findRepeated());
    const q = await loadPuzzleQueue('newest', {}, { repeated });
    // One per position: the three games with the same one are one puzzle.
    expect(q.map((p) => [p.dejaVu, Math.round(p.weight)]).sort()).toEqual([
      [false, 25],
      [true, 50],
    ]);
    const only = await loadPuzzleQueue('newest', { dejaVu: true }, { repeated });
    expect(only.map((p) => p.dejaVu)).toEqual([true]);
    expect(await loadPuzzleQueue('newest', { dejaVu: true })).toHaveLength(0);
  });

  it('builds a puzzle only when it is asked for, and once', async () => {
    await repeatedGames();
    const q = await loadPuzzleQueue('newest');
    const last = q.find((p) => p.gameId === 'chesscom:4')!;
    const puzzle = last.build();
    expect(puzzle).toMatchObject({ id: last.id, solutionUci: 'a2a7', tried: false, weight: 25 });
    // The rating of its own game, not the usual one.
    expect(puzzle.rating).toBeGreaterThan(1000);
    expect(last.build()).toBe(puzzle);
  });

  it('counts the sessions with the advice behind them, and saves both', async () => {
    await repeatedGames();
    const { counts, daily, plan } = await JOBS.sessions();
    expect(counts).toMatchObject({ daily: 2, dejavu: 1, focus: 0 });
    expect(daily).toEqual({ due: 0, fresh: 2 });
    expect(plan).toBeNull();
    expect(await lastRepeated()).toHaveLength(3);
  });

  it('reads the games only for a filter that asks about them', async () => {
    await repeatedGames();
    const all = vi.spyOn(db.games, 'toArray');
    await loadPuzzleQueue('newest', { phase: 'endgame' });
    expect(all).not.toHaveBeenCalled();
    expect(await loadPuzzleQueue('newest', { timeClass: 'blitz' })).toHaveLength(0);
    expect(await loadPuzzleQueue('newest', { timeClass: 'rapid' })).toHaveLength(2);
    expect(all).toHaveBeenCalledTimes(2);
    all.mockRestore();
  });
});

describe('one clear answer (D-550)', () => {
  const add = (n: number, over: Partial<StoredMistake>) =>
    db.mistakes.add(
      mistake({
        id: `chesscom:${n}:30`,
        gameId: `chesscom:${n}`,
        positionKey: `p${n}`,
        fenBefore: boardOf(n),
        ...over,
      }),
    );
  const ids = async (filter = {}) =>
    (await loadPuzzleQueue('newest', filter)).map((p) => p.gameId).sort();

  it('leaves out mistakes where many moves are right, unless there is nothing else', async () => {
    await add(1, { goodMoves: 1 });
    await add(2, { goodMoves: 4 });
    expect(await ids()).toEqual(['chesscom:1']);
    expect(await ids({ kind: 'missed_win' })).toEqual(['chesscom:1']);
    expect(await ids({ gameId: 'chesscom:2' })).toEqual(['chesscom:2']);
    expect((await nextReview()).puzzles).toBe(1);
  });

  it('keeps them in the Deja vu session: there the usual move is the lesson', async () => {
    await add(1, { goodMoves: 1 });
    await add(2, { goodMoves: 4 });
    const repeated = new Set(['chesscom:1:30', 'chesscom:2:30']);
    const queue = await loadPuzzleQueue('newest', { dejaVu: true }, { repeated });
    expect(queue).toHaveLength(2);
  });

  it('counts the good moves of old mistakes in the background', async () => {
    await add(1, {});
    await add(2, { goodMoves: 4 });
    const asked: string[] = [];
    const lines = (fen: string) => {
      asked.push(fen);
      return Promise.resolve([
        { uci: 'a2a7', eval: { cp: 500 } },
        { uci: 'a2a6', eval: { cp: 480 } },
        { uci: 'a2a5', eval: { cp: 0 } },
      ]);
    };
    const engine = { lines, terminate() {} } as unknown as Engine;
    await checkOldPuzzles(() => engine);
    expect(asked).toHaveLength(1);
    expect((await db.mistakes.get('chesscom:1:30'))!.goodMoves).toBe(2);
    // The number goes to the account (D-614).
    expect((await db.syncQueue.toArray()).map((i) => i.payload)).toEqual([
      { gameId: 'chesscom:1' },
    ]);
    await checkOldPuzzles(() => engine);
    expect(asked).toHaveLength(1);
  });
});
