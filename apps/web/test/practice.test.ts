import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/data/db';
import { Engine, type WorkerLike } from '../src/engine/engine';
import { judgePractice, loadPractice, nextPractice, savePractice } from '../src/puzzles/practice';
import { setPuzzleEngine } from '../src/puzzles/check-engine';

/** A pretend Stockfish: the score of each position, from the side to move's view. */
class FakeWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  private fen = '';
  constructor(private readonly scoreOf: (fen: string) => number) {}
  private send(data: string) {
    setTimeout(() => this.onmessage?.({ data } as MessageEvent), 0);
  }
  postMessage(cmd: string) {
    if (cmd === 'uci') this.send('uciok');
    else if (cmd === 'isready') this.send('readyok');
    else if (cmd.startsWith('position fen ')) this.fen = cmd.slice(13);
    else if (cmd.startsWith('go')) {
      this.send(`info depth 16 score cp ${this.scoreOf(this.fen)} pv e8d8`);
      this.send('bestmove e8d8');
    }
  }
  terminate() {}
}

/** White to move and up two rooks. */
const FEN = '4k3/8/8/8/8/8/R7/1R2K3 w - - 0 1';
const row = (id: string, rating: number) =>
  `${id},${rating},3k4/8/8/8/8/8/R7/1R2K3 b - - 0 1,d8e8 b1b8 e8d7 a2a7`;

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(() => {
  setPuzzleEngine(null);
  vi.unstubAllGlobals();
});

describe('Lichess practice', () => {
  it('loads the files around the level, and not the same puzzle twice', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      return new Response(url.includes('1400') ? row('one', 1410) : row('two', 1300));
    });
    // Without games the level is 1500, and puzzles are a bit easier than that.
    const first = (await nextPractice('pin', false))!;
    expect(asked).toEqual(['/lichess-puzzles/pin-1400.csv', '/lichess-puzzles/pin-1200.csv']);
    await savePractice(first, true, false);
    const second = (await nextPractice('pin', false))!;
    expect(second.id).not.toBe(first.id);
    expect(await nextPractice('pin', false, new Set([second.id]))).toBeNull();
    // Every file is downloaded once.
    expect(new Set(asked).size).toBe(asked.length);
  });

  it('tries a failed download again', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await expect(nextPractice('skewer', false)).rejects.toThrow('404');
    vi.stubGlobal('fetch', async () => new Response(row('three', 1400)));
    expect(await nextPractice('skewer', false)).not.toBeNull();
  });

  it('changes neither the attempts nor the puzzle rating of your own mistakes', async () => {
    const { before, after } = await savePractice(
      { id: 'x', rating: 1500, before: '', opening: '', fen: '', solution: [] },
      true,
      false,
    );
    expect(after.rating.rating).toBeGreaterThan(before.rating.rating);
    expect((await loadPractice()).done.x!.solved).toBe(true);
    expect(await db.attempts.count()).toBe(0);
    expect(await db.settings.get('puzzleRating')).toBeUndefined();
    // The account gets the puzzle and the level on Lichess puzzles, and nothing else (D-629).
    expect((await db.syncQueue.toArray()).map((i) => i.payload)).toEqual([
      { lichess: { x: (await loadPractice()).done.x }, ratings: { lichess: after.rating } },
    ]);
  });

  it('takes the answer without the engine, and explains a wrong move with it', async () => {
    expect(await judgePractice(FEN, 'b1b8', 'b1b8')).toEqual({ correct: true });
    // White is winning, and after any White move Black is equal.
    setPuzzleEngine(
      new Engine({ createWorker: () => new FakeWorker((fen) => (fen.includes(' w ') ? 900 : 0)) }),
    );
    const wrong = await judgePractice(FEN, 'b1b8', 'e1d1');
    expect(wrong).toMatchObject({ correct: false, close: false });
    expect(wrong.correct === false && wrong.why.join(' ')).toContain('winning chance');
  });

  it('a move that is good too is no miss', async () => {
    setPuzzleEngine(
      new Engine({
        createWorker: () => new FakeWorker((fen) => (fen.includes(' w ') ? 900 : -900)),
      }),
    );
    expect(await judgePractice(FEN, 'b1b8', 'b1b7')).toMatchObject({ correct: false, close: true });
  });
});
