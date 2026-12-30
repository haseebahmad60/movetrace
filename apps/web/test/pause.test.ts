import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '@movetrace/core';
import { db, type GameAnalysis } from '../src/data/db';
import { Engine, type WorkerLike } from '../src/engine/engine';
import { rememberRun, unfinishedGames } from '../src/engine/unfinished';
import { workTime } from '../src/engine/work-clock';

const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const HOUR = 60 * 60_000;

/** An engine that starts, and then says only what the test lets it say. */
function quietEngine() {
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    terminate() {},
    postMessage(cmd) {
      if (cmd === 'uci') say('uciok');
      if (cmd === 'isready') say('readyok');
    },
  };
  const say = (data: string) =>
    queueMicrotask(() => worker.onmessage?.({ data } as MessageEvent<string>));
  return { engine: new Engine({ createWorker: () => worker }), say };
}

describe('a phone that was locked during a search (D-610)', () => {
  let now = 0;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const settle = () => new Promise((r) => setTimeout(r, 5));

  it('does not take the pause for a hanging engine', async () => {
    const { engine, say } = quietEngine();
    const answer = engine.analyze(FEN, 14);
    await settle();
    const start = workTime();
    say('info depth 1 score cp 20 pv e2e4');
    await settle();
    // The clock jumps, and the page's timer rings once when it wakes up.
    now += HOUR;
    vi.advanceTimersToNextTimer();
    expect(engine.dead).toBe(false);
    say('info depth 2 score cp 20 pv e2e4');
    now += 500;
    say('bestmove e2e4');
    expect((await answer).bestUci).toBe('e2e4');
    // The hour is not work, so it does not count for "minutes left".
    expect(workTime() - start).toBeLessThan(2000);
    engine.terminate();
  });

  it('still gives up on an engine that never answers', async () => {
    const { engine } = quietEngine();
    const answer = engine.analyze(FEN, 14).catch((e: Error) => e.message);
    await settle();
    vi.advanceTimersByTime(59_000);
    expect(engine.dead).toBe(false);
    vi.advanceTimersByTime(1_000);
    expect(await answer).toMatch(/did not answer within 60 s/);
  });

  it('does not count the time between two searches as a pause', async () => {
    const { engine, say } = quietEngine();
    await engine.whenReady();
    now += HOUR;
    const start = workTime();
    const answer = engine.analyze(FEN, 14);
    await settle();
    say('bestmove e2e4');
    await answer;
    expect(workTime() - start).toBe(0);
    engine.terminate();
  });
});

describe('an analysis that was cut off (D-611)', () => {
  const saved = new Map<string, string>();
  const games = ['a', 'b', 'c'].map((id) => ({ id }) as Game);
  const done = (gameId: string, analyzedAt = Date.now()) =>
    db.analyses.put({ gameId, analyzedAt } as GameAnalysis);
  const ids = async () => (await unfinishedGames()).map((g) => g.id);

  beforeEach(async () => {
    saved.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => saved.set(k, v),
      removeItem: (k: string) => saved.delete(k),
    });
    await db.delete();
    await db.open();
    await db.games.bulkPut(games);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('goes on with the games that are left', async () => {
    // An older analysis: this game was in the run to be analyzed again.
    await done('b', 1);
    rememberRun(games);
    await done('a');
    expect(await ids()).toEqual(['b', 'c']);
  });

  it('forgets a run that ended or was stopped', async () => {
    rememberRun(games)();
    expect(await ids()).toEqual([]);
  });

  it('leaves out games that were removed', async () => {
    rememberRun(games);
    await db.games.delete('b');
    expect(await ids()).toEqual(['a', 'c']);
  });

  it('stops trying when nothing gets done', async () => {
    rememberRun(games);
    for (const expected of [3, 3, 0]) {
      const open = await unfinishedGames();
      expect(open).toHaveLength(expected);
      if (open.length) rememberRun(open);
    }
    expect(await ids()).toEqual([]);
  });

  it('keeps trying while games get done', async () => {
    rememberRun(games);
    rememberRun(await unfinishedGames());
    await done('a');
    rememberRun(await unfinishedGames());
    await done('b');
    expect(await ids()).toEqual(['c']);
  });

  it('survives a damaged note', async () => {
    saved.set('movetrace:unfinishedAnalysis', '{"ids":3');
    expect(await ids()).toEqual([]);
  });
});
