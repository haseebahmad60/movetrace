import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '@movetrace/core';
import { db } from '../src/data/db';
import { loadDejaVu, resetDejaVuCache, setKeysWorkerFactory } from '../src/dejavu/dejavu';
import { dejaVuLines } from '../src/dejavu/dejavu-lists';
import type { Engine } from '../src/engine/engine';
import { startRepeatCheck, stopRepeatCheck } from '../src/engine/repeat-run';
import { searchPositions } from '../src/engine/repeat-search';
import { dataGeneration } from '../src/data/generation';
import { JOBS } from '../src/data/heavy-jobs';
import { replayKeys } from '../src/data/keys';
import { loadOpeningGames } from '../src/openings/openings';
import { homeStamp } from '../src/home/saved-plan';
import type { KeysWorker } from '../src/dejavu/dejavu';

type Search = typeof searchPositions;

/** Engines that answer from a list, and break on the positions in `broken`. */
function fakeEngines(cp: (key: string) => number = () => 0, broken: string[] = []) {
  const made: { alive: boolean }[] = [];
  const seen: string[] = [];
  const create = () => {
    const engine = { alive: true };
    made.push(engine);
    return {
      analyze: async (fen: string) => {
        await new Promise((r) => setTimeout(r, 1));
        const key = fen.split(' ').slice(0, 4).join(' ');
        if (!engine.alive || broken.includes(key)) throw new Error('crashed');
        seen.push(key);
        return { eval: { cp: cp(key) }, bestUci: 'a2a3', pv: ['a2a3'] };
      },
      terminate: () => {
        engine.alive = false;
      },
    } as unknown as Engine;
  };
  return { made, seen, create };
}

// The run asks the worker for its sums and starts real engines. Here both are simple stand-ins.
const engines = vi.hoisted(() => ({ create: null as null | (() => unknown) }));
vi.mock('../src/data/heavy', () => ({
  heavy: { openRepeats: () => import('../src/data/heavy-jobs').then((m) => m.JOBS.openRepeats()) },
}));
vi.mock('../src/engine/repeat-search', async (original) => {
  const real = await original<{ searchPositions: Search }>();
  const search: Search = (keys, opts) =>
    real.searchPositions(keys, {
      ...opts,
      createEngine: (engines.create ?? opts.createEngine) as () => Engine,
    });
  return { searchPositions: search };
});

const LINE = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 6. Ng5';
const game = (n: number, pgn: string): Game => ({
  id: `chesscom:${n}`,
  platform: 'chesscom',
  platformGameId: String(n),
  account: 'tester',
  url: `https://www.chess.com/game/live/${n}`,
  pgn,
  playedAt: n * 1000,
  timeClass: 'rapid',
  timeControl: '600',
  color: 'white',
  result: 'loss',
  opponent: 'someone',
  playerRating: 1500,
  opponentRating: 1500,
  openingEco: null,
});
const GAMES = [
  game(1, `${LINE} O-O 7. O-O h6 *`),
  game(2, `${LINE} d5 7. exd5 Na5 *`),
  game(3, `${LINE} h6 7. Nf3 a6 *`),
];
/** White is fine everywhere, until the knight stands on g5. */
const score = (key: string) => (key.includes('p1N1/') ? -300 : 0);

let restore: () => void;
beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  resetDejaVuCache();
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
  engines.create = null;
  vi.restoreAllMocks();
});

const run = (keys: string[], e: ReturnType<typeof fakeEngines>, more = {}) =>
  searchPositions(keys, {
    engines: 3,
    signal: new AbortController().signal,
    onProgress: () => {},
    createEngine: e.create,
    ...more,
  });

describe('searching single positions (D-520)', () => {
  it('shares the positions among the engines and saves every answer', async () => {
    const keys = Array.from({ length: 100 }, (_, i) => `position ${i} w -`);
    const e = fakeEngines();
    const progress: number[] = [];
    await run(keys, e, { onProgress: (done: number) => progress.push(done) });
    expect(e.made).toHaveLength(3);
    expect(e.made.every((x) => !x.alive)).toBe(true);
    expect(e.seen).toHaveLength(100);
    expect(progress).toEqual([40, 80, 100]);
    expect(await db.positionEvals.get(keys[7]!)).toEqual({
      key: keys[7],
      eval: { cp: 0 },
      bestUci: 'a2a3',
      pv: ['a2a3'],
    });
  });

  it('leaves out a position that breaks an engine, and gives up when nothing works', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const one = fakeEngines(undefined, ['b b w -']);
    await run(['a a w -', 'b b w -', 'c c w -'], one, { engines: 1 });
    expect(await db.positionEvals.count()).toBe(2);
    expect(one.made).toHaveLength(2);

    const all = ['d d w -', 'e e w -', 'f f w -'];
    await expect(run(all, fakeEngines(undefined, all), { engines: 1 })).rejects.toThrow('crashed');
  });

  it('leaves out what a sync brought from another device meanwhile (D-631)', async () => {
    const keys = Array.from({ length: 100 }, (_, i) => `position ${i} w -`);
    const e = fakeEngines();
    await run(keys, e, {
      onProgress: (done: number) =>
        done === 40 &&
        db.positionEvals.bulkPut(
          keys.slice(40).map((key) => ({ key, eval: { cp: 5 }, bestUci: 'b2b3', pv: ['b2b3'] })),
        ),
    });
    expect(e.seen).toHaveLength(40);
    expect(e.made.every((x) => !x.alive)).toBe(true);
    expect(await db.positionEvals.get(keys[99]!)).toMatchObject({ eval: { cp: 5 } });
  });

  it('keeps what it found when it is stopped', async () => {
    const stop = new AbortController();
    const keys = Array.from({ length: 100 }, (_, i) => `position ${i} w -`);
    await run(keys, fakeEngines(), {
      signal: stop.signal,
      onProgress: () => stop.abort(),
    });
    expect(await db.positionEvals.count()).toBe(40);
  });
});

describe('Deja vu for games that are not analyzed (D-520)', () => {
  it('finds the mistake that repeats after a check, and has nothing left to check', async () => {
    await db.games.bulkPut(GAMES);
    const before = await dejaVuLines(await loadDejaVu(), {});
    expect(before.all.positions.every((l) => l.lead.status === 'unknown')).toBe(true);

    const e = fakeEngines(score);
    engines.create = e.create;
    const stamp = await homeStamp();
    const generation = dataGeneration();
    await startRepeatCheck();
    // The pages hear of it, and the home page works its advice out again.
    expect(dataGeneration()).toBeGreaterThan(generation);
    expect(await homeStamp()).not.toBe(stamp);

    resetDejaVuCache();
    const { all, analyzed } = await dejaVuLines(await loadDejaVu(), {});
    const { lead } = all.positions[0]!;
    expect(lead).toMatchObject({ ply: 10, games: 3, slips: 3, status: 'open' });
    expect(lead.habit!.san).toBe('Ng5');
    expect(analyzed).toBe(0);
    expect(new Set(e.seen).size).toBe(e.seen.length);
    expect((await JOBS.openRepeats()).keys).toEqual([]);

    const [first] = await loadOpeningGames();
    expect(first!.analyzed).toBe(false);
    expect(first!.win![10]).toBeCloseTo(50);
    expect(first!.win![11]).toBeLessThan(30);
  });

  it('goes on after Stop, without searching anything twice', async () => {
    await db.games.bulkPut(GAMES);
    const e = fakeEngines(score);
    engines.create = () => {
      stopRepeatCheck();
      return e.create();
    };
    await startRepeatCheck();
    expect(await db.positionEvals.count()).toBe(0);
    engines.create = e.create;
    await startRepeatCheck();
    const { keys } = await JOBS.openRepeats();
    expect(keys).toEqual([]);
    expect(new Set(e.seen).size).toBe(e.seen.length);
  });
});
