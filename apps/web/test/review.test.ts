import { beforeEach, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { gameAccuracy, type Game } from '@movetrace/core';
import { db } from '../src/db';
import type { WorkerLike } from '../src/engine/engine';
import { deepScannedGames, timeLeft } from '../src/engine/deep';
import { analyzeDeep, analyzeForReview, forgetUnfinishedReviews } from '../src/engine/review';
import { countOldReviews } from '../src/old-reviews';
import { loadGameRows } from '../src/stats';
import { DEEP_SCAN } from '../src/engine/settings';

/**
 * A pretend Stockfish in MultiPV 2 mode: for any position it answers with the first two
 * legal moves as the best and second-best lines.
 */
class MultiPvWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  sent: string[] = [];
  terminated = false;
  searches = 0;
  private fen = '';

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
      if (moves[1]) this.send(`info depth 14 multipv 2 score cp -50 pv ${moves[1]}`);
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

describe('analyzeForReview', () => {
  beforeEach(async () => {
    forgetUnfinishedReviews();
    await db.delete();
    await db.open();
  });

  it('analyzes every position with two lines, reports progress and saves it', async () => {
    const workers: MultiPvWorker[] = [];
    const progress: number[] = [];
    const r = await analyzeForReview(GAME, (p) => progress.push(p.done), {
      engines: 2,
      createWorker: () => {
        const w = new MultiPvWorker();
        workers.push(w);
        return w;
      },
    });
    expect(workers).toHaveLength(2);
    expect(workers[0]!.sent).toContain('setoption name MultiPV value 2');
    expect(r.positions).toHaveLength(4);
    expect(r.positions.every((p) => p.second && p.second.uci !== p.bestUci)).toBe(true);
    expect(progress.at(-1)).toBe(4);
    expect((await db.gameReviews.get(GAME.id))?.positions).toHaveLength(4);
  });

  describe('recovery (D-064)', () => {
    it('replaces a crashed worker, retries its position and finishes', async () => {
      const f = factory(['crash', 2]);
      const restarts: number[] = [];
      const r = await analyzeForReview(GAME, (p) => restarts.push(p.restarts), {
        engines: 1,
        createWorker: f.createWorker,
      });
      expect(r.positions).toHaveLength(4);
      expect(r.positions.every((p) => p !== undefined)).toBe(true);
      expect(f.made).toHaveLength(2);
      expect(f.made[0]!.terminated).toBe(true);
      expect(restarts.at(-1)).toBe(1);
    });

    it('replaces a hung worker after the timeout', async () => {
      const f = factory(['hang', 1]);
      const r = await analyzeForReview(GAME, () => {}, {
        engines: 1,
        createWorker: f.createWorker,
        moveTimeoutMs: 50,
      });
      expect(r.positions).toHaveLength(4);
      expect(f.made).toHaveLength(2);
    });

    it('keeps finished positions when a position keeps failing, and resumes from there', async () => {
      // Works for two positions, then every worker crashes on its first search.
      const f = factory(['crash', 3], ['crash', 1], ['crash', 1]);
      await expect(
        analyzeForReview(GAME, () => {}, { engines: 1, createWorker: f.createWorker }),
      ).rejects.toThrow(/crashed/);
      expect(await db.gameReviews.get(GAME.id)).toBeUndefined();

      // Try again: only the two missing positions are analyzed.
      const retry = factory();
      const progress: number[] = [];
      const r = await analyzeForReview(GAME, (p) => progress.push(p.done), {
        engines: 1,
        createWorker: retry.createWorker,
      });
      expect(progress[0]).toBe(2);
      expect(retry.made[0]!.searches).toBe(2);
      expect(r.positions.every((p) => p !== undefined)).toBe(true);
    });

    it('stops every worker at once when the review is cancelled', async () => {
      const f = factory(['hang', 1], ['hang', 1]);
      const controller = new AbortController();
      const run = analyzeForReview(GAME, () => {}, {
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

  describe('a reviewed game counts as analyzed (D-430)', () => {
    /** White is fine until 2. Nf3, then Black is much better. */
    const blunder = (fen: string) => (fen.includes('5N2') ? 600 : 0);
    const review = () =>
      analyzeForReview(GAME, () => {}, {
        createWorker: factory(['ok', 1, blunder]).createWorker,
        engines: 1,
      });

    it('gets its accuracy, mistakes and puzzles from the review', async () => {
      await db.games.put(GAME);
      expect(await loadGameRows()).toMatchObject([{ accuracy: null, analyzed: false }]);
      const r = await review();

      expect(await loadGameRows()).toMatchObject([
        { accuracy: gameAccuracy(r.positions, 'white', 'white'), analyzed: true },
      ]);
      expect((await db.mistakes.toArray()).map((m) => m.id)).toEqual([`${GAME.id}:2`]);
      const saved = (await db.analyses.get(GAME.id))!;
      expect(saved).toMatchObject({ depth: 14, history: true, analyzedAt: r.createdAt });
      expect(saved.positions.some((p) => 'second' in p)).toBe(false);
      expect((await db.gameKeys.get(GAME.id))?.keys).toHaveLength(3);
      expect(await db.syncQueue.toArray()).toMatchObject([
        { kind: 'game', payload: { gameId: GAME.id } },
      ]);
    });

    it('leaves a game alone that was analyzed before', async () => {
      await db.games.put(GAME);
      const before = { gameId: GAME.id, depth: 14, positions: [], analyzedAt: 5, ms: 1 };
      await db.analyses.put(before);
      await review();
      expect(await db.analyses.toArray()).toEqual([before]);
      expect(await db.mistakes.count()).toBe(0);
      expect(await db.syncQueue.count()).toBe(0);
    });

    it('saves nothing for a game that was removed meanwhile', async () => {
      await review();
      expect(await db.analyses.count()).toBe(0);
      expect(await db.mistakes.count()).toBe(0);
    });

    it('counts the reviews from before, once', async () => {
      // A review made before the game's analysis was saved with it.
      const old = await review();
      await db.games.put(GAME);
      await countOldReviews();
      expect(await db.analyses.get(GAME.id)).toMatchObject({ analyzedAt: old.createdAt });
      expect(await db.mistakes.count()).toBe(1);

      await db.analyses.clear();
      await countOldReviews();
      expect(await db.analyses.count()).toBe(0);
    });
  });

  describe('deep scan (D-370)', () => {
    const quiet = () => {};

    it('searches deeper with a limit, and is saved next to the normal scan', async () => {
      const normal = await analyzeForReview(GAME, quiet, { createWorker: factory().createWorker });
      const f = factory();
      await analyzeDeep(GAME, quiet, { engines: 1, createWorker: f.createWorker });
      const go = `go depth ${DEEP_SCAN.depth} nodes ${DEEP_SCAN.nodes}`;
      expect(f.made[0]!.sent.filter((c) => c.startsWith('go'))).toEqual([go, go, go, go]);
      const row = (await db.gameReviews.get(GAME.id))!;
      expect(row.depth).toBe(14);
      expect(row.positions).toEqual(normal.positions);
      expect(row.deep).toMatchObject({ depth: DEEP_SCAN.depth });
      expect(row.deep!.positions).toHaveLength(4);
    });

    it('never touches the analysis, the mistakes or the sync queue', async () => {
      await db.games.put(GAME);
      await analyzeForReview(GAME, quiet, { createWorker: factory().createWorker });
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
      await analyzeForReview(GAME, quiet, { createWorker: factory().createWorker });
      await analyzeDeep(GAME, quiet, { createWorker: factory().createWorker });
      await analyzeForReview(GAME, quiet, { createWorker: factory().createWorker });
      expect((await db.gameReviews.get(GAME.id))!.deep?.positions).toHaveLength(4);
    });

    it('makes the normal scan first for a game that was never reviewed (D-374)', async () => {
      await db.games.put(GAME);
      expect(await deepScannedGames()).toEqual(new Set());
      await analyzeDeep(GAME, quiet, { createWorker: factory().createWorker });
      const row = (await db.gameReviews.get(GAME.id))!;
      expect(row.depth).toBe(14);
      expect(row.positions).toHaveLength(4);
      expect(row.deep).toMatchObject({ depth: DEEP_SCAN.depth });
      expect(await deepScannedGames()).toEqual(new Set([GAME.id]));
    });

    it('saves nothing for a game that was removed meanwhile', async () => {
      await analyzeDeep(GAME, quiet, { createWorker: factory().createWorker });
      expect(await db.gameReviews.count()).toBe(0);
    });

    it('goes on where it was stopped, without mixing in normal positions', async () => {
      const f = factory(['hang', 3]);
      const controller = new AbortController();
      const run = analyzeDeep(
        GAME,
        ({ done }) => done === 2 && setTimeout(() => controller.abort(), 5),
        { engines: 1, createWorker: f.createWorker, signal: controller.signal },
      );
      await expect(run).rejects.toThrow(/Stopped/);

      const normal = factory();
      await analyzeForReview(GAME, quiet, { engines: 1, createWorker: normal.createWorker });
      expect(normal.made[0]!.searches).toBe(4);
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
