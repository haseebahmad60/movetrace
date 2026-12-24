import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newReviewState, puzzleFromMistake, type Game } from '@movetrace/core';
import { db, type StoredMistake } from '../src/db';
import { Engine, type WorkerLike } from '../src/engine/engine';
import {
  firstStep,
  judgeMove,
  loadPuzzleQueue,
  loadPuzzleRating,
  migratePuzzleRating,
  nextStep,
  play,
  recordAttempt,
  setPuzzleEngine,
} from '../src/puzzles';
import { preparePuzzle, setExplainEngine } from '../src/explain';
import { skipPuzzle } from '../src/skips';
import { loadOverview } from '../src/stats';
import { resetSyncForTests } from '../src/sync';

/**
 * A pretend Stockfish that answers from a table: for each position (FEN without move
 * counters), its score from the side to move's view and its best move.
 */
class ScriptedWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  private fen = '';
  constructor(private readonly table: Map<string, { cp: number; best: string; pv?: string }>) {}
  private send(data: string) {
    setTimeout(() => this.onmessage?.({ data } as MessageEvent), 0);
  }
  postMessage(cmd: string) {
    if (cmd === 'uci') this.send('uciok');
    else if (cmd === 'isready') this.send('readyok');
    else if (cmd.startsWith('position fen ')) this.fen = cmd.slice(13);
    else if (cmd.startsWith('go')) {
      const key = this.fen.split(' ').slice(0, 4).join(' ');
      const hit = this.table.get(key) ?? { cp: 0, best: '0000', pv: undefined };
      this.send(`info depth 12 score cp ${hit.cp} pv ${hit.pv ?? hit.best}`);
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

describe('judgeMove and nextStep judge each step against its own baseline (D-057)', () => {
  it('a later step uses the eval after the reply, not the first position', async () => {
    const p = puzzleFromMistake(mistake({ winBefore: 90 }));
    const step1 = firstStep(p);
    expect(step1.expectedWin).toBe(90);
    expect(p.moves).toBe(3);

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

    expect((await judgeMove(step2, 'b1b8')).correct).toBe(true);
    expect(good.isCheckmate()).toBe(true);
    // +0.8 keeps this step's result. Against the first position's 90% it was failed.
    expect((await judgeMove(step2, 'b1b7')).correct).toBe(true);
    expect((await judgeMove({ ...step2, expectedWin: step1.expectedWin }, 'b1b7')).correct).toBe(
      false,
    );
    // -1.5 (about 36%) loses 23 points from this step's 59%: genuinely losing, rejected.
    expect((await judgeMove(step2, 'a7a1')).correct).toBe(false);
  });

  it('stops a line once the puzzle moves are done, without asking the engine', async () => {
    const p = puzzleFromMistake(mistake({ winBefore: 60 }));
    expect(p.moves).toBe(1);
    expect(await nextStep(firstStep(p), 'a2a7', 1, p.moves)).toBeNull();
  });
});

describe('answers that save a draw, and lines that end early', () => {
  const use = (rows: [string, { cp: number; best: string }][]) =>
    setPuzzleEngine(new Engine({ createWorker: () => new ScriptedWorker(new Map(rows)) }));

  it('any move that saves the draw is right, and one that loses is not', async () => {
    use([
      [key(play(START, 'a2a7').fen()), { cp: 0, best: 'e8d8' }],
      [key(play(START, 'a2a6').fen()), { cp: 25, best: 'e8d8' }],
      [key(play(START, 'a2a1').fen()), { cp: 400, best: 'e8d8' }],
    ]);
    const level = { fen: START, ply: 60, bestUci: 'a2a7', expectedWin: 50 };
    expect(await judgeMove(level, 'a2a6')).toEqual({ correct: true });
    expect(await judgeMove(level, 'a2a1')).toMatchObject({ correct: false, close: false });
  });

  it('is done when the answer ends the game', async () => {
    const mate = play(START, 'a2a7');
    mate.move('Kd8');
    const step = { fen: mate.fen(), ply: 2, bestUci: 'b1b8', expectedWin: 100 };
    expect(await nextStep(step, 'b1b8', 1, 3)).toBeNull();
  });

  it('is done when the engine has no reply', async () => {
    const fen = '8/8/8/8/8/1k6/1P6/K7 w - - 0 1';
    const done = play(fen, 'a1b1');
    use([[key(done.fen()), { cp: 0, best: '(none)' }]]);
    expect(await nextStep({ fen, ply: 0, bestUci: 'a1b1', expectedWin: 50 }, 'a1b1', 1, 3)).toBe(
      null,
    );
  });

  it('a stored line that stops short lets the engine go on', async () => {
    // Two moves long, but the puzzle asks for three: the engine answers from there.
    const step = { fen: START, ply: 0, bestUci: 'a2a7', expectedWin: 80, line: ['a2a7', 'e8d8'] };
    const first = play(START, 'a2a7');
    use([
      [key(first.fen()), { cp: -200, best: 'e8f8' }],
      [key(play(first.fen(), 'e8f8').fen()), { cp: 200, best: 'b1b8' }],
    ]);
    const res = await nextStep(step, 'a2a7', 1, 3);
    expect(res).toMatchObject({ reply: 'e8f8', next: { bestUci: 'b1b8' } });
    expect(res!.next.line).toBeUndefined();
  });
});

describe('nextStep plays the stored line to its end (D-170)', () => {
  // Nc7+ forks king and rook.
  const FORK = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
  const line = ['b5c7', 'e8d7', 'c7a8', 'd7d6'];
  const p = puzzleFromMistake(
    mistake({ fenBefore: FORK, bestUci: 'b5c7', bestLine: line, winBefore: 60 }),
  );
  const afterReply = play(play(FORK, 'b5c7').fen(), 'e8d7');
  const use = (rows: [string, { cp: number; best: string }][]) =>
    setPuzzleEngine(new Engine({ createWorker: () => new ScriptedWorker(new Map(rows)) }));

  it('answers from the line and goes on even when the position is already won', async () => {
    expect(p.moves).toBe(2);
    // +9 for the player: before D-170 the puzzle stopped here, before the rook was taken.
    use([[key(afterReply.fen()), { cp: 900, best: 'c7a8' }]]);
    const res = await nextStep(firstStep(p), 'b5c7', 1, p.moves);
    expect(res).toMatchObject({ reply: 'e8d7', next: { bestUci: 'c7a8', line: ['c7a8', 'd7d6'] } });
  });

  it('keeps the stored answer when the engine now likes another move equally well', async () => {
    use([
      [key(afterReply.fen()), { cp: 300, best: 'c7d5' }],
      [key(play(afterReply.fen(), 'c7a8').fen()), { cp: -300, best: 'd7d6' }],
    ]);
    expect((await nextStep(firstStep(p), 'b5c7', 1, 2))!.next.bestUci).toBe('c7a8');
  });

  it("drops the line when its next move doesn't hold up", async () => {
    use([
      [key(afterReply.fen()), { cp: 300, best: 'c7d5' }],
      [key(play(afterReply.fen(), 'c7a8').fen()), { cp: 300, best: 'd7d6' }],
    ]);
    const { next } = (await nextStep(firstStep(p), 'b5c7', 1, 2))!;
    expect(next.bestUci).toBe('c7d5');
    expect(next.line).toBeUndefined();
  });

  it('after another good move the engine answers, and a won position ends the puzzle', async () => {
    const other = play(FORK, 'b5d6');
    use([
      [key(other.fen()), { cp: -900, best: 'e8d7' }],
      [key(play(other.fen(), 'e8d7').fen()), { cp: 900, best: 'd6e4' }],
    ]);
    expect(await nextStep(firstStep(p), 'b5d6', 1, 2)).toBeNull();
  });
});

describe('preparePuzzle (D-170)', () => {
  const FORK = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
  const m = mistake({ fenBefore: FORK, bestUci: 'b5c7', winBefore: 60 });

  it('finds the missing engine line, saves it, and sets the length by it', async () => {
    await db.mistakes.put(m);
    const pv = 'b5c7 e8d7 c7a8 d7d6';
    const table = new Map([[key(FORK), { cp: 100, best: 'b5c7', pv }]]);
    setExplainEngine(new Engine({ createWorker: () => new ScriptedWorker(table) }));
    const before = { ...puzzleFromMistake(m), weight: 99, dejaVu: true };
    expect(before).toMatchObject({ moves: 1, line: [] });
    const ready = await preparePuzzle(before);
    expect(ready).toMatchObject({ moves: 2, line: pv.split(' '), weight: 99, dejaVu: true });
    expect((await db.mistakes.get(m.id))!.bestLine).toEqual(pv.split(' '));
    setExplainEngine(null);
  });

  it('still gives a playable puzzle when the mistake is gone', async () => {
    expect(await preparePuzzle(puzzleFromMistake(m))).toMatchObject({ moves: 1, line: ['b5c7'] });
  });
});

describe('judgeMove never accepts the game move, and says why a move is wrong (D-083, D-084)', () => {
  const after = (uci: string) => key(play(START, uci).fen());
  const useTable = (rows: [string, { cp: number; best: string }][]) =>
    setPuzzleEngine(new Engine({ createWorker: () => new ScriptedWorker(new Map(rows)) }));

  it('refuses the mistake itself, even when a shallow check thinks it is fine', async () => {
    // Black sees -300, so the game move still looks winning here.
    useTable([
      [after('e1d2'), { cp: -300, best: 'e8e7' }],
      [after('e1f2'), { cp: -300, best: 'e8e7' }],
    ]);
    const step = firstStep(puzzleFromMistake(mistake()));
    const v = await judgeMove(step, 'e1d2');
    expect(v.correct).toBe(false);
    expect(v).toMatchObject({
      why: ['Kd2 is the move you played in the game.', "Black's best answer is Ke7."],
    });
    // Another move with the same eval is right.
    expect(await judgeMove(step, 'e1f2')).toEqual({ correct: true });
  });

  it('on a later step the same move is judged on its merits', async () => {
    useTable([[after('e1d2'), { cp: -300, best: 'e8e7' }]]);
    const step = { ...firstStep(puzzleFromMistake(mistake())), mistakeUci: undefined };
    expect(await judgeMove(step, 'e1d2')).toEqual({ correct: true });
  });

  // One rule for a right answer, the same as in the review (D-190).
  it('sends a playable but weaker move back as close, not as a success', async () => {
    // Win chance from 90% to about 77%: still winning, but it loses 13 points.
    useTable([[after('e1f2'), { cp: -330, best: 'e8e7' }]]);
    const v = await judgeMove(firstStep(puzzleFromMistake(mistake({ winBefore: 90 }))), 'e1f2');
    expect(v).toMatchObject({ correct: false, close: true, inGame: false });
  });

  it('accepts another move that is about as good', async () => {
    useTable([[after('e1f2'), { cp: -270, best: 'e8e7' }]]);
    const v = await judgeMove(firstStep(puzzleFromMistake(mistake())), 'e1f2');
    expect(v).toEqual({ correct: true });
  });

  it('never calls the move from the game close', async () => {
    const m = mistake();
    useTable([[after(m.playedUci), { cp: -110, best: 'e8e7' }]]);
    const v = await judgeMove(firstStep(puzzleFromMistake(m)), m.playedUci);
    expect(v).toMatchObject({ correct: false, close: false, inGame: true });
  });

  it('gives the reply and the win chance for another wrong move', async () => {
    useTable([[after('e1f2'), { cp: 200, best: 'e8e7' }]]);
    const v = await judgeMove(firstStep(puzzleFromMistake(mistake())), 'e1f2');
    expect(v).toEqual({
      correct: false,
      close: false,
      inGame: false,
      why: ["Black's best answer is Ke7.", 'Your winning chance goes from 75% to 32%.'],
    });
  });
});

describe('practice before the review date (D-082)', () => {
  it('logs the attempt but leaves the schedule and its sync alone', async () => {
    const p = puzzleFromMistake(mistake());
    const first = await recordAttempt(p, true, 5);
    expect(first.early).toBe(false);
    const saved = await db.reviews.get(p.id);
    for (let i = 0; i < 3; i++) expect((await recordAttempt(p, true, 5)).early).toBe(true);
    expect(await db.reviews.get(p.id)).toEqual(saved);
    expect(saved!.retired).toBe(false);
    expect(await db.attempts.count()).toBe(4);
    const kinds = (await db.syncQueue.toArray()).map((i) => i.kind);
    expect(kinds.filter((k) => k === 'review')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'attempt')).toHaveLength(4);
    // A miss counts whenever it happens.
    const miss = await recordAttempt(p, false, 5);
    expect(miss).toMatchObject({ early: false, review: { successStreak: 0 } });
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
});

describe('moving old puzzle ratings to the current scale (D-075)', () => {
  /** A rating saved before D-058: no seededFrom, started at 1500. */
  const oldRating = (games: number, rating = 1450) => ({ rating, rd: 80, vol: 0.06, games });
  const saved = async () =>
    (await db.settings.get('puzzleRating'))?.value as Record<string, unknown>;

  /**
   * n first attempts (and a few repeats), each at its own mistake in its own game with
   * the given game rating. `gone` of the mistakes are removed afterwards (archived or
   * dropped by a reanalysis).
   */
  async function history(n: number, gameRating: number | null, gone = 0) {
    for (let i = 0; i < n; i++) {
      const gid = `chesscom:${100 + i}`;
      await db.games.put(game(gid, gameRating, 1000 + i));
      await db.mistakes.put(mistake({ id: `${gid}:30`, gameId: gid }));
      await db.attempts.add({
        puzzleId: `${gid}:30`,
        solved: i % 3 !== 0,
        secondsTaken: 5,
        attemptedAt: 10_000 + i,
      });
      // A later retry: never part of the rating.
      await db.attempts.add({
        puzzleId: `${gid}:30`,
        solved: true,
        secondsTaken: 5,
        attemptedAt: 90_000 + i,
      });
    }
    for (let i = 0; i < gone; i++) await db.mistakes.delete(`chesscom:${100 + i}:30`);
  }

  it('no saved rating: starts from the game ratings, nothing to migrate', async () => {
    await db.games.put(game('chesscom:1', 1200, 1));
    expect(await migratePuzzleRating()).toBe(false);
    expect(await loadPuzzleRating()).toMatchObject({ rating: 1200, seededFrom: 1200, games: 0 });
    expect(await db.settings.get('puzzleRating')).toBeUndefined();
  });

  it('an old rating with fewer than 30 puzzles is rebuilt from its first attempts', async () => {
    await history(8, 600);
    await db.settings.put({ key: 'puzzleRating', value: oldRating(8) });
    expect(await migratePuzzleRating(5)).toBe(true);
    const r = await saved();
    expect(r.migration).toMatchObject({ method: 'replayed', replayed: 8, unknown: 0, at: 5 });
    expect(r.games).toBe(8);
    expect(r.rating as number).toBeLessThan(1000);
  });

  it("an old rating with 30+ puzzles is rebuilt too, on each player's own scale", async () => {
    const results: number[] = [];
    for (const level of [600, 1200, 2000]) {
      await Promise.all(db.tables.map((t) => t.clear()));
      await history(30, level);
      await db.settings.put({ key: 'puzzleRating', value: oldRating(30, 1450) });
      await migratePuzzleRating();
      const r = await saved();
      expect(r.migration).toMatchObject({ method: 'replayed', replayed: 30 });
      expect((r.migration as { from: unknown }).from).toEqual(oldRating(30, 1450));
      // Solving 2 of 3 puzzles rated near the game rating puts the player above it,
      // within a few hundred points, whatever the old 1500-based number was.
      expect(r.rating as number).toBeGreaterThan(level);
      expect(r.rating as number).toBeLessThan(level + 600);
      results.push(r.rating as number);
    }
    expect(results[0]!).toBeLessThan(results[1]!);
    expect(results[1]!).toBeLessThan(results[2]!);
  });

  it('with no game ratings, the replay starts from the neutral 1500', async () => {
    await history(30, null);
    await db.settings.put({ key: 'puzzleRating', value: oldRating(30, 1100) });
    await migratePuzzleRating();
    const r = await saved();
    expect(r.migration).toMatchObject({ method: 'replayed' });
    expect(r.seededFrom).toBeNull();
  });

  it('with most mistakes missing or archived, keeps the old value and widens it', async () => {
    await history(30, 1200, 20);
    await db.settings.put({ key: 'puzzleRating', value: oldRating(30, 1380) });
    await migratePuzzleRating();
    const r = await saved();
    expect(r).toMatchObject({ rating: 1380, games: 30, rd: 250 });
    expect(r.migration).toMatchObject({ method: 'widened', unknown: 20 });
  });

  it('uses the difficulty an attempt recorded when its mistake is gone (D-074)', async () => {
    await history(10, 1200, 10);
    await db.attempts.toCollection().modify((a) => {
      a.puzzleRating = 1200;
    });
    await db.settings.put({ key: 'puzzleRating', value: oldRating(10, 1450) });
    await migratePuzzleRating();
    expect((await saved()).migration).toMatchObject({ method: 'replayed', replayed: 10 });
  });

  it('migrates once: later runs and reloads leave the rating alone', async () => {
    await history(30, 1200);
    await db.settings.put({ key: 'puzzleRating', value: oldRating(30) });
    expect(await migratePuzzleRating()).toBe(true);
    const first = await saved();
    // New games would change a fresh migration's start; the saved rating must not move.
    await db.games.put(game('chesscom:999', 2400, 99_999_999));
    expect(await migratePuzzleRating()).toBe(false);
    db.close();
    await db.open();
    expect(await migratePuzzleRating()).toBe(false);
    expect(await saved()).toEqual(first);
    expect(await loadPuzzleRating()).toEqual(first);
  });

  it('the next attempt saves the migration before it rates', async () => {
    await history(3, 600);
    await db.settings.put({ key: 'puzzleRating', value: oldRating(3) });
    const p = puzzleFromMistake(
      mistake({ id: 'chesscom:500:30', gameId: 'chesscom:500' }),
      600,
      600,
    );
    const res = await recordAttempt(p, true, 5);
    expect(res.rating!.before.migration).toMatchObject({ method: 'replayed' });
    expect((await saved()).migration).toMatchObject({ method: 'replayed' });
  });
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

  it('mixes due reviews into a 400-puzzle backlog, one in every third place', async () => {
    await seed(9, NOW - 1);
    const q = await loadPuzzleQueue('shuffled', {}, { now: NOW });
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
    const first = (await loadOverview(NOW)).next!.id;
    const q = await loadPuzzleQueue('shuffled', {}, { now: NOW, first });
    expect(q[0]!.id).toBe(first);
    expect(q).toHaveLength(300);
    expect(new Set(q.map((p) => p.id)).size).toBe(300);

    // Solved since: the old address no longer pulls it to the front.
    await db.reviews.put({ ...newReviewState(first, NOW), dueAt: NOW + DAY });
    const later = await loadPuzzleQueue('shuffled', {}, { now: NOW, first });
    expect(later.some((p) => p.id === first)).toBe(false);
  });

  it('shows the most expensive new mistake on the home page, else the most overdue review', async () => {
    await seed(9, NOW - 1);
    await db.reviews.update('chesscom:4:30', { dueAt: NOW - DAY });
    await db.mistakes.update('chesscom:50:30', { drop: 99 });
    expect((await loadOverview(NOW)).next!.id).toBe('chesscom:50:30');
    await skipPuzzle('chesscom:50:30', NOW);
    expect((await loadOverview(NOW)).next!.id).not.toBe('chesscom:50:30');
    await db.mistakes.bulkDelete(Array.from({ length: 391 }, (_, i) => `chesscom:${i + 9}:30`));
    expect((await loadOverview(NOW)).next!.id).toBe('chesscom:4:30');
    await db.mistakes.clear();
    expect((await loadOverview(NOW)).next).toBeNull();
  });

  it('leaves out puzzles that are not due yet, except as extra practice at the end', async () => {
    await seed(5, NOW + DAY);
    const daily = await loadPuzzleQueue('shuffled', {}, { now: NOW });
    expect(daily.some((p) => isReview(p.id, 5))).toBe(false);

    await db.mistakes.bulkDelete(Array.from({ length: 390 }, (_, i) => `chesscom:${i + 10}:30`));
    const practice = await loadPuzzleQueue('shuffled', { phase: 'endgame' }, { now: NOW });
    expect(practice).toHaveLength(10);
    expect(practice.slice(0, 5).some((p) => isReview(p.id, 5))).toBe(false);
    const worst = await loadPuzzleQueue(
      'shuffled',
      { phase: 'endgame' },
      { now: NOW, worstFirst: true, limit: 5 },
    );
    expect(worst.some((p) => isReview(p.id, 5))).toBe(false);
  });

  it('shows one position once, also when it was a mistake in several games', async () => {
    await seed(0, NOW);
    await db.mistakes.toCollection().modify((m) => {
      m.positionKey = `p${Number(m.gameId.split(':')[1]) % 40}`;
    });
    const q = await loadPuzzleQueue('shuffled', {}, { now: NOW });
    expect(q).toHaveLength(40);
    expect((await loadOverview(NOW)).waiting).toEqual({ due: 0, fresh: 40 });

    // Solved once: the same position from the other games stays away too.
    await db.reviews.put({ ...newReviewState(q[0]!.id, NOW), dueAt: NOW + DAY });
    expect(await loadPuzzleQueue('shuffled', {}, { now: NOW })).toHaveLength(39);
  });

  it('moves a skipped puzzle to the end for a day, even with its own address', async () => {
    await seed(0, NOW);
    await db.mistakes.bulkDelete(Array.from({ length: 380 }, (_, i) => `chesscom:${i + 20}:30`));
    const first = 'chesscom:3:30';
    await skipPuzzle(first, NOW);
    const q = await loadPuzzleQueue('shuffled', {}, { now: NOW, first });
    expect(q).toHaveLength(20);
    expect(q.at(-1)!.id).toBe(first);
    const worst = await loadPuzzleQueue('shuffled', {}, { now: NOW, worstFirst: true });
    expect(worst.at(-1)!.id).toBe(first);
    const tomorrow = await loadPuzzleQueue('shuffled', {}, { now: NOW + DAY, first });
    expect(tomorrow[0]!.id).toBe(first);
  });

  it('a practice set leaves out what was tried today, until nothing else is left', async () => {
    await seed(0, Date.now());
    await db.mistakes.bulkDelete(Array.from({ length: 397 }, (_, i) => `chesscom:${i + 3}:30`));
    const load = () => loadPuzzleQueue('shuffled', { phase: 'endgame' });
    const all = await load();
    expect(all).toHaveLength(3);
    await recordAttempt(all[0]!, true, 5);
    await recordAttempt(all[1]!, false, 5);
    expect((await load()).map((p) => p.id)).toEqual([all[2]!.id]);
    await recordAttempt(all[2]!, true, 5);
    expect(await load()).toHaveLength(3);
  });

  it('a missed puzzle is not back until tomorrow', async () => {
    await seed(0, Date.now());
    const [p] = await loadPuzzleQueue('shuffled');
    await recordAttempt(p!, false, 5);
    const soon = Date.now() + DAY / 2;
    const again = await loadPuzzleQueue('shuffled', {}, { now: soon });
    expect(again.some((x) => x.id === p!.id)).toBe(false);
    expect(
      (await loadPuzzleQueue('shuffled', {}, { now: Date.now() + DAY + 1 }))
        .slice(0, 3)
        .some((x) => x.id === p!.id),
    ).toBe(true);
  });
});
