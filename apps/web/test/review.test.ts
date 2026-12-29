import { beforeEach, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { gameAccuracy, type Game } from '@movetrace/core';
import { db } from '../src/data/db';
import type { WorkerLike } from '../src/engine/engine';
import { deepScannedGames, timeLeft } from '../src/engine/deep';
import { analyzeDeep, forgetUnfinishedReviews, loadReview } from '../src/engine/review';
import { loadGameRows } from '../src/progress/stats';
import { DEEP_SCAN } from '../src/engine/settings';

/**
 * A pretend Stockfish: for any position it answers with the first legal move as the best one,
 * and with the next one as the second-best when it is asked for more than one line.
 */
class MultiPvWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  sent: string[] = [];
  terminated = false;
  searches = 0;
  private fen = '';
  private lines = 1;

  /** 'crash' or 'hang' on search number `breakOn` (1-based); 'ok' never breaks. */
  constructor(
    private readonly mode: 'ok' | 'crash' | 'hang' = 'ok',
    private readonly breakOn = 1,
    /** The score of the best move, for the side to move. */
    private readonly cp: number | ((fen: string) => number) = 30,
  ) {}

  private send(data: string) {
    setTimeout(() => this.onmessage?.({ data } as MessageEvent), 1);
  }

  postMessage(cmd: string) {
    this.sent.push(cmd);
    if (cmd === 'uci') this.send('uciok');
    else if (cmd === 'isready') this.send('readyok');
    else if (cmd.startsWith('setoption name MultiPV value '))
      this.lines = Number(cmd.split(' ').at(-1));
    else if (cmd.startsWith('position fen ')) this.fen = positionOf(cmd);
    else if (cmd.startsWith('go')) {
      this.searches++;
      if (this.mode !== 'ok' && this.searches >= this.breakOn) {
        if (this.mode === 'crash')
          setTimeout(
            () => this.onerror?.({ message: 'RuntimeError: unreachable' } as ErrorEvent),
            1,
          );
        return;
      }
      const moves = new Chess(this.fen).moves({ verbose: true }).map((m) => m.lan);
      if (!moves.length) {
        this.send('info depth 0 score mate 0');
        this.send('bestmove (none)');
        return;
      }
      const cp = typeof this.cp === 'number' ? this.cp : this.cp(this.fen);
      this.send(`info depth 14 multipv 1 score cp ${cp} pv ${moves[0]}`);
      if (moves[1] && this.lines > 1)
        this.send(`info depth 14 multipv 2 score cp -50 pv ${moves[1]}`);
      this.send(`bestmove ${moves[0]}`);
    }
  }

  terminate() {
    this.terminated = true;
  }
}

/** The position in "position fen <fen> moves <move> ...". */
function positionOf(cmd: string): string {
  const [fen, moves] = cmd.slice('position fen '.length).split(' moves ');
  const chess = new Chess(fen);
  for (const m of moves?.split(' ') ?? []) chess.move({ from: m.slice(0, 2), to: m.slice(2, 4) });
  return chess.fen();
}

/** Hands out workers in the given modes, then healthy ones. */
function factory(...plan: ConstructorParameters<typeof MultiPvWorker>[]) {
  const made: MultiPvWorker[] = [];
  return {
    made,
    createWorker: () => {
      const w = new MultiPvWorker(...(plan[made.length] ?? []));
      made.push(w);
      return w;
    },
  };
}

const GAME: Game = {
  id: 'chesscom:r1',
  platform: 'chesscom',
  platformGameId: 'r1',
  account: 'me',
  url: 'https://www.chess.com/game/live/1',
  pgn: '1. e4 e5 2. Nf3 *',
  playedAt: 1,
  timeClass: 'rapid',
  timeControl: '600',
  color: 'white',
  result: 'draw',
  opponent: 'you',
  playerRating: null,
  opponentRating: null,
  openingEco: null,
};

describe('loadReview (D-551)', () => {
  beforeEach(async () => {
    forgetUnfinishedReviews();
    await db.delete();
    await db.open();
    await db.games.put(GAME);
  });

  /** White is fine until 2. Nf3, then Black is much better. */
  const blunder = (fen: string) => (fen.includes('5N2') ? 600 : 0);
  const quiet = () => {};
  const review = (f = factory(), game = GAME) =>
    loadReview(game, quiet, { engines: 1, createWorker: f.createWorker });
  const searches = (w: MultiPvWorker | undefined) =>
    w?.sent.filter((c) => c.startsWith('go')) ?? [];

  it('analyzes a new game for the whole app, and shows the same numbers', async () => {
    expect(await loadGameRows()).toMatchObject([{ accuracy: null, analyzed: false }]);
    const r = await review(factory(['ok', 1, blunder]));
    const saved = (await db.analyses.get(GAME.id))!;
    expect(saved).toMatchObject({ depth: 14, history: true });
    expect(saved.positions.some((p) => 'second' in p)).toBe(false);
    expect(r.positions.map((p) => p.eval)).toEqual(saved.positions.map((p) => p.eval));
    expect(await loadGameRows()).toMatchObject([
      { accuracy: gameAccuracy(r.positions, 'white', 'white'), analyzed: true },
    ]);
    const [mistake] = await db.mistakes.toArray();
    // Of the two moves the engine compared, the second loses little.
    expect(mistake).toMatchObject({ id: `${GAME.id}:2`, goodMoves: 2 });
    expect((await db.gameKeys.get(GAME.id))?.keys).toHaveLength(3);
    expect(await db.syncQueue.toArray()).toMatchObject([
      { kind: 'game', payload: { gameId: GAME.id } },
    ]);
  });

  it('several engines share the work', async () => {
    const f = factory();
    const progress: string[] = [];
    await loadReview(GAME, (p) => progress.push(`${p.step} ${p.done}/${p.total}`), {
      engines: 2,
      createWorker: f.createWorker,
    });
    expect(f.made).toHaveLength(2);
    expect(progress).toContain('first 4/4');
  });

  it('searches nothing again for a game that was reviewed', async () => {
    const first = await review();
    const f = factory();
    expect(await review(f)).toEqual(first);
    expect(f.made).toHaveLength(0);
  });

  describe('a game that was analyzed before', () => {
    /** White plays the engine's first move, 1. e4, and the rest are other moves. */
    const analyzed = (over = {}) => ({
      gameId: GAME.id,
      depth: 14,
      positions: ['e2e4', 'a7a6', 'a2a3', 'a7a5'].map((uci) => ({
        eval: { cp: 25 },
        bestUci: uci,
        pv: [uci],
      })),
      analyzedAt: 5,
      ms: 1,
      history: true as const,
      ...over,
    });

    it('keeps its numbers, and only looks for the second-best moves', async () => {
      await db.analyses.put(analyzed());
      const f = factory();
      const r = await review(f);
      expect(r.positions.map((p) => p.eval)).toEqual(analyzed().positions.map((p) => p.eval));
      // One move was the engine's. The quick look shows that others are about as good.
      expect(searches(f.made[0])).toEqual(['go depth 11']);
      expect(r.positions.every((p) => p.second === null)).toBe(true);
      expect(await db.analyses.toArray()).toEqual([analyzed()]);
      expect(await db.syncQueue.count()).toBe(0);
    });

    it('finds the second-best move where the best one stands out', async () => {
      const positions = analyzed().positions.map((p) => ({ ...p, eval: { cp: 300 } }));
      await db.analyses.put(analyzed({ positions }));
      const f = factory();
      const r = await review(f);
      expect(searches(f.made[0])).toEqual(['go depth 11', 'go depth 14']);
      expect(r.positions.map((p) => p.second?.uci ?? null)).toEqual(['a2a3', null, null, null]);
    });

    it('asks for the second-best moves again after a new analysis', async () => {
      await db.analyses.put(analyzed());
      await review();
      await db.analyses.put(analyzed({ analyzedAt: 6 }));
      const f = factory();
      await review(f);
      expect(f.made).toHaveLength(1);
      expect(await db.gameReviews.get(GAME.id)).toMatchObject({ analyzedAt: 6 });
    });

    it('replaces an analysis from before the lines were kept', async () => {
      const positions = analyzed().positions.map(({ pv: _, ...p }) => p);
      await db.analyses.put(analyzed({ positions }));
      const r = await review();
      const now = (await db.analyses.get(GAME.id))!;
      expect(now.analyzedAt).toBeGreaterThan(5);
      expect(now.positions.every((p) => p.pv)).toBe(true);
      expect(r.positions[0]!.eval).toEqual(now.positions[0]!.eval);
    });

    it('takes the numbers of an analysis that finished during the review', async () => {
      const f = factory();
      const run = loadReview(
        GAME,
        (p) => void (p.step === 'first' && p.done === 1 && db.analyses.put(analyzed())),
        { engines: 1, createWorker: f.createWorker },
      );
      expect((await run).positions[0]!.eval).toEqual({ cp: 25 });
      expect(await db.analyses.toArray()).toEqual([analyzed()]);
    });
  });

  it('saves nothing for a game that was removed meanwhile', async () => {
    await db.games.clear();
    expect((await review()).positions).toHaveLength(4);
    expect(await db.analyses.count()).toBe(0);
    expect(await db.mistakes.count()).toBe(0);
    expect(await db.gameReviews.count()).toBe(0);
  });

  describe('recovery (D-064)', () => {
    it('replaces a crashed worker, retries its position and finishes', async () => {
      const f = factory(['crash', 2]);
      const restarts: number[] = [];
      const r = await loadReview(GAME, (p) => restarts.push(p.restarts), {
        engines: 1,
        createWorker: f.createWorker,
      });
      expect(r.positions).toHaveLength(4);
      expect(f.made).toHaveLength(2);
      expect(f.made[0]!.terminated).toBe(true);
      expect(restarts.at(-1)).toBe(1);
    });

    it('replaces a hung worker after the timeout', async () => {
      const f = factory(['hang', 1]);
      const r = await loadReview(GAME, quiet, {
        engines: 1,
        createWorker: f.createWorker,
        moveTimeoutMs: 50,
      });
      expect(r.positions).toHaveLength(4);
      expect(f.made).toHaveLength(2);
    });

    it('keeps finished positions when a position keeps failing, and resumes from there', async () => {
      // Every position gets one search here, whatever the depth: nothing changes in the game.
      const f = factory(['crash', 3], ['crash', 1], ['crash', 1]);
      await expect(review(f)).rejects.toThrow(/crashed/);
      expect(await db.analyses.count()).toBe(0);

      const whole = factory();
      await review(whole, { ...GAME, id: 'chesscom:r2' });
      const retry = factory();
      await review(retry);
      expect(retry.made[0]!.searches).toBe(whole.made[0]!.searches - 2);
    });

    it('stops every worker at once when the review is cancelled', async () => {
      const f = factory(['hang', 1], ['hang', 1]);
      const controller = new AbortController();
      const run = loadReview(GAME, quiet, {
        engines: 2,
        createWorker: f.createWorker,
        signal: controller.signal,
      });
      await new Promise((r) => setTimeout(r, 20));
      controller.abort();
      await expect(run).rejects.toThrow(/Stopped/);
      expect(f.made).toHaveLength(2);
      expect(f.made.every((w) => w.terminated)).toBe(true);
    });
  });

  describe('deep scan (D-370)', () => {
    it('searches deeper with a limit, and is saved next to the normal scan', async () => {
      await review();
      const normal = (await db.gameReviews.get(GAME.id))!;
      const f = factory();
      await analyzeDeep(GAME, quiet, { engines: 1, createWorker: f.createWorker });
      const go = `go depth ${DEEP_SCAN.depth} nodes ${DEEP_SCAN.nodes}`;
      expect(f.made[0]!.sent.filter((c) => c.startsWith('go'))).toEqual([go, go, go, go]);
      const row = (await db.gameReviews.get(GAME.id))!;
      expect(row.seconds).toEqual(normal.seconds);
      expect(row.deep).toMatchObject({ depth: DEEP_SCAN.depth });
      expect(row.deep!.positions).toHaveLength(4);
    });

    it('never touches the analysis, the mistakes or the sync queue', async () => {
      await review();
      const stats = () =>
        Promise.all([db.analyses, db.mistakes, db.syncQueue].map((t) => t.toArray()));
      const before = await stats();
      await analyzeDeep(GAME, quiet, {
        engines: 1,
        createWorker: factory(['ok', 1, 900]).createWorker,
      });
      expect((await db.gameReviews.get(GAME.id))!.deep!.positions[1]!.eval).toEqual({ cp: -900 });
      expect(await stats()).toEqual(before);
    });

    it('stays when the normal scan is made again', async () => {
      await review();
      await analyzeDeep(GAME, quiet, { createWorker: factory().createWorker });
      await db.analyses.clear();
      await review();
      expect((await db.gameReviews.get(GAME.id))!.deep?.positions).toHaveLength(4);
    });

    it('makes the normal scan first for a game that was never reviewed (D-374)', async () => {
      expect(await deepScannedGames()).toEqual(new Set());
      await analyzeDeep(GAME, quiet, { createWorker: factory().createWorker });
      const row = (await db.gameReviews.get(GAME.id))!;
      expect(row.seconds).toHaveLength(4);
      expect(await db.analyses.count()).toBe(1);
      expect(row.deep).toMatchObject({ depth: DEEP_SCAN.depth });
      expect(await deepScannedGames()).toEqual(new Set([GAME.id]));
    });

    it('saves nothing for a game that was removed meanwhile', async () => {
      await db.games.clear();
      await analyzeDeep(GAME, quiet, { createWorker: factory().createWorker });
      expect(await db.gameReviews.count()).toBe(0);
    });

    it('goes on where it was stopped, without mixing in normal positions', async () => {
      await review();
      const f = factory(['hang', 3]);
      const controller = new AbortController();
      const run = analyzeDeep(
        GAME,
        ({ done }) => done === 2 && setTimeout(() => controller.abort(), 5),
        { engines: 1, createWorker: f.createWorker, signal: controller.signal },
      );
      await expect(run).rejects.toThrow(/Stopped/);

      const again = factory();
      await analyzeDeep(GAME, quiet, { engines: 1, createWorker: again.createWorker });
      expect(again.made[0]!.searches).toBe(2);
    });

    it('says how long it takes once it knows its speed', () => {
      expect(timeLeft(4_000, 4, 60)).toBeNull();
      expect(timeLeft(20_000, 10, 60)).toBe(2);
      expect(timeLeft(20_000, 10, 1)).toBe(1);
    });
  });
});
