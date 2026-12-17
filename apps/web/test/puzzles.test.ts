import { beforeEach, describe, expect, it, vi } from 'vitest';
import { puzzleFromMistake, type Game } from '@movetrace/core';
import { db, type StoredMistake } from '../src/db';
import { Engine, type WorkerLike } from '../src/engine/engine';
import {
  firstStep,
  isCorrect,
  loadPuzzleRating,
  nextStep,
  play,
  recordAttempt,
  setPuzzleEngine,
} from '../src/puzzles';
import { resetSyncForTests } from '../src/sync';

/**
 * A pretend Stockfish that answers from a table: for each position (FEN without move
 * counters), its score from the side to move's view and its best move.
 */
class ScriptedWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  private fen = '';
  constructor(private readonly table: Map<string, { cp: number; best: string }>) {}
  private send(data: string) {
    setTimeout(() => this.onmessage?.({ data } as MessageEvent), 0);
  }
  postMessage(cmd: string) {
    if (cmd === 'uci') this.send('uciok');
    else if (cmd === 'isready') this.send('readyok');
    else if (cmd.startsWith('position fen ')) this.fen = cmd.slice(13);
    else if (cmd.startsWith('go')) {
      const key = this.fen.split(' ').slice(0, 4).join(' ');
      const hit = this.table.get(key) ?? { cp: 0, best: '0000' };
      this.send(`info depth 12 score cp ${hit.cp} pv ${hit.best}`);
      this.send(`bestmove ${hit.best}`);
    }
  }
  terminate() {}
}

const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

// White to move, up a rook. Two-rook endgame with room for a few moves.
const START = '4k3/8/8/8/8/8/R7/1R2K3 w - - 0 1';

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
    positionKey: key(START),
    structureKey: 's',
    motifs: [],
    ...over,
  };
}

function game(id: string, rating: number | null, playedAt: number): Game {
  return {
    id,
    platform: 'chesscom',
    account: 'tester',
    platformGameId: id.split(':')[1]!,
    url: 'https://www.chess.com/game/live/1',
    pgn: '1. e4 e5 *',
    playedAt,
    timeControl: '600',
    timeClass: 'rapid',
    color: 'white',
    result: 'win',
    opponent: 'x',
    playerRating: rating,
    opponentRating: 1500,
    openingEco: null,
  };
}

beforeEach(async () => {
  resetSyncForTests();
  setPuzzleEngine(null);
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('isCorrect and nextStep judge each step against its own baseline (D-057)', () => {
  it('a later step uses the eval after the reply, not the first position', async () => {
    const p = puzzleFromMistake(mistake({ winBefore: 90 }));
    const step1 = firstStep(p);
    expect(step1.expectedWin).toBe(90);
    expect(p.moves).toBe(5);

    const afterBest = play(START, 'a2a7');
    const afterReply = play(afterBest.fen(), 'e8d8');
    const good = play(afterReply.fen(), 'b1b8'); // mate
    const okay = play(afterReply.fen(), 'b1b7'); // keeps a big edge
    const bad = play(afterReply.fen(), 'a7a1'); // gives most of it back
    const table = new Map([
      [key(afterBest.fen()), { cp: -500, best: 'e8d8' }],
      // The reply found counterplay: the player now faces only +1.0 (about 59%).
      [key(afterReply.fen()), { cp: 100, best: 'b1b8' }],
      // Scores are from the side to move (Black) after the player's move.
      [key(okay.fen()), { cp: -80, best: 'd8c8' }],
      [key(bad.fen()), { cp: 150, best: 'd8c8' }],
    ]);
    setPuzzleEngine(new Engine({ createWorker: () => new ScriptedWorker(table) }));

    const res = await nextStep(step1, 'a2a7', 1, p.moves);
    expect(res).not.toBeNull();
    const step2 = res!.next;
    expect(res!.reply).toBe('e8d8');
    expect(step2.bestUci).toBe('b1b8');
    expect(step2.expectedWin).toBeCloseTo(59.2, 0);

    expect(await isCorrect(step2, 'b1b8')).toBe(true);
    expect(good.isCheckmate()).toBe(true);
    // +0.8 keeps this step's result. Against the first position's 90% it was failed.
    expect(await isCorrect(step2, 'b1b7')).toBe(true);
    expect(await isCorrect({ ...step2, expectedWin: step1.expectedWin }, 'b1b7')).toBe(false);
    // -1.5 (about 36%) loses 23 points from this step's 59%: genuinely losing, rejected.
    expect(await isCorrect(step2, 'a7a1')).toBe(false);
  });

  it('stops a line once the puzzle moves are done, without asking the engine', async () => {
    const p = puzzleFromMistake(mistake({ winBefore: 60 }));
    expect(p.moves).toBe(1);
    expect(await nextStep(firstStep(p), 'a2a7', 1, p.moves)).toBeNull();
  });
});

describe('recordAttempt (D-059)', () => {
  it('saves the attempt with its moves, the review, the rating and the sync rows together', async () => {
    await db.games.bulkPut([game('chesscom:1', 900, 1), game('chesscom:2', 1000, 2)]);
    const p = puzzleFromMistake(mistake(), 900, 950);
    const res = await recordAttempt(p, true, 12, false, 2);
    expect(res.rating?.before.rating).toBe(950);
    expect(res.rating!.after.rating).toBeGreaterThan(950);
    const [attempt] = await db.attempts.toArray();
    expect(attempt).toMatchObject({ puzzleId: p.id, solved: true, moves: 2 });
    expect(await db.reviews.get(p.id)).toBeDefined();
    expect((await loadPuzzleRating()).games).toBe(1);
    const kinds = (await db.syncQueue.toArray()).map((i) => i.kind).sort();
    expect(kinds).toEqual(['attempt', 'review']);
  });

  it('saves nothing when a step fails midway: no attempt without its rating', async () => {
    const p = puzzleFromMistake(mistake());
    const spy = vi.spyOn(db.syncQueue, 'add').mockRejectedValueOnce(new Error('disk full'));
    await expect(recordAttempt(p, true, 5)).rejects.toThrow('disk full');
    spy.mockRestore();
    expect(await db.attempts.count()).toBe(0);
    expect(await db.reviews.count()).toBe(0);
    expect(await db.settings.get('puzzleRating')).toBeUndefined();
    // Trying again works, and counts as the first attempt.
    const ok = await recordAttempt(p, true, 5);
    expect(ok.rating).not.toBeNull();
  });

  it('two attempts at the same puzzle at once rate it only once', async () => {
    const p = puzzleFromMistake(mistake());
    const [a, b] = await Promise.all([recordAttempt(p, true, 5), recordAttempt(p, false, 6)]);
    expect([a.rating, b.rating].filter((r) => r !== null)).toHaveLength(1);
    expect(await db.attempts.count()).toBe(2);
    expect((await loadPuzzleRating()).games).toBe(1);
    expect(await db.syncQueue.count()).toBe(4);
    // Only one of the two earns the first-try bonus.
    expect([a.xp, b.xp].sort((x, y) => x - y)).toEqual([1, 2 * 20]);
  });
});

describe('loadPuzzleRating (D-058)', () => {
  it('starts from the median of recent game ratings', async () => {
    await db.games.bulkPut([
      game('chesscom:1', 600, 1),
      game('chesscom:2', 640, 2),
      game('chesscom:3', 700, 3),
    ]);
    expect(await loadPuzzleRating()).toMatchObject({ rating: 640, seededFrom: 640, games: 0 });
  });

  it('rebuilds an old 1500-based rating with few puzzles on the new scale', async () => {
    await db.games.put(game('chesscom:1', 600, 1));
    await db.mistakes.put(mistake({ winBefore: 60 }));
    await db.attempts.add({
      puzzleId: 'chesscom:1:30',
      solved: true,
      secondsTaken: 5,
      attemptedAt: 10,
    });
    await db.settings.put({
      key: 'puzzleRating',
      value: { rating: 1480, rd: 300, vol: 0.06, games: 1 },
    });
    const r = await loadPuzzleRating();
    expect(r.games).toBe(1);
    expect(r.rating).toBeGreaterThan(600);
    expect(r.rating).toBeLessThan(800);
  });

  it('keeps an old rating that already has many puzzles', async () => {
    const old = { rating: 1320, rd: 70, vol: 0.06, games: 40 };
    await db.settings.put({ key: 'puzzleRating', value: old });
    expect(await loadPuzzleRating()).toEqual(old);
  });
});
