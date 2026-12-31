import { afterEach, describe, expect, it } from 'vitest';
import { Engine, type WorkerLike } from '../src/engine/engine';
import { answerMove, otherSide } from '../src/board/playout';
import { setPuzzleEngine } from '../src/puzzles/check-engine';
import { play } from '../src/puzzles/puzzles';

/** A pretend Stockfish: a score (side to move's view) and a line for each position. */
class ScriptedWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  private fen = '';
  constructor(private readonly table: Record<string, { cp: number; pv: string }>) {}
  private send(data: string) {
    setTimeout(() => this.onmessage?.({ data } as MessageEvent), 0);
  }
  postMessage(cmd: string) {
    if (cmd === 'uci') this.send('uciok');
    else if (cmd === 'isready') this.send('readyok');
    else if (cmd.startsWith('position fen ')) this.fen = cmd.slice(13);
    else if (cmd.startsWith('go')) {
      const hit = this.table[this.fen]!;
      this.send(`info depth 12 score cp ${hit.cp} pv ${hit.pv}`);
      this.send(`bestmove ${hit.pv.split(' ')[0]}`);
    }
  }
  terminate() {}
}

// White's queen can go to d4, where the d8 queen takes it, or stay safe on d2.
const FEN = '3qk3/8/8/8/8/8/3P4/3QK3 w - - 0 1';
const step = { fen: FEN, ply: 40, bestUci: 'e1e2', expectedWin: 60, mistakeUci: 'd1a4' };
const script = (table: Record<string, { cp: number; pv: string }>) =>
  setPuzzleEngine(new Engine({ createWorker: () => new ScriptedWorker(table) }));

afterEach(() => setPuzzleEngine(null));

describe('answerMove (D-181)', () => {
  it('answers a good move and sets up the next turn', async () => {
    const after = play(FEN, 'e1e2').fen();
    script({ [after]: { cp: -100, pv: 'e8e7 e2e3' } });
    const a = await answerMove(step, 'e1e2');
    expect(a).toMatchObject({ good: true, why: [], reply: 'e8e7', end: null });
    expect(a.next).toMatchObject({ ply: 42, bestUci: 'e2e3', expectedWin: a.win });
    expect(a.next!.fen).toBe(play(after, 'e8e7').fen());
    expect(a.win).toBeGreaterThan(55);
  });

  it('plays the punishment of a bad move, with the reasons', async () => {
    const after = play(FEN, 'd1b3').fen();
    script({ [after]: { cp: 500, pv: 'd8d2 e1d2' } });
    const a = await answerMove(step, 'd1b3');
    expect(a.good).toBe(false);
    expect(a.why.join(' ')).toMatch(/taking your pawn on d2/);
    expect(a.reply).toBe('d8d2');
    expect(a.next).not.toBeNull();
  });

  it('hands the other side its turn, judged from their side (D-650)', async () => {
    const after = play(FEN, 'e1e2').fen();
    const own = play(after, 'd8d2').fen();
    script({
      [after]: { cp: -100, pv: 'e8e7 e2e3' },
      [own]: { cp: 900, pv: 'e2d2' },
    });
    const a = await answerMove(step, 'e1e2');
    const theirs = otherSide(step, after, a)!;
    expect(theirs).toEqual({ fen: after, ply: 41, bestUci: 'e8e7', expectedWin: 100 - a.win });
    // Black gives the queen for a pawn: a mistake of Black, and White gets the next turn.
    const b = await answerMove(theirs, 'd8d2');
    expect(b).toMatchObject({ good: false, close: false, reply: 'e2d2' });
    expect(b.win).toBeLessThan(theirs.expectedWin);
    expect(otherSide(theirs, own, b)).toMatchObject({ ply: 42, bestUci: 'e2d2' });
    expect(otherSide(theirs, own, b)!.expectedWin).toBeGreaterThan(90);
    // Nothing is left to play after the end of the game.
    expect(otherSide(theirs, own, { ...b, reply: null })).toBeNull();
  });

  it('never accepts the move from the game', async () => {
    script({ [play(FEN, 'd1a4').fen()]: { cp: -100, pv: 'e8e7' } });
    const a = await answerMove(step, 'd1a4');
    expect(a.good).toBe(false);
    expect(a.why[0]).toMatch(/the move you played in the game/);
  });

  it('ends at checkmate, by either side, and at stalemate', async () => {
    const mate = { ...step, fen: '6k1/5ppp/8/8/8/8/8/3RK3 w - - 0 1', bestUci: 'd1d8' };
    expect(await answerMove(mate, 'd1d8')).toMatchObject({ good: true, end: 'win', next: null });

    const lost = { ...step, fen: '3r2k1/8/8/8/8/8/5PPP/6K1 w - - 0 1', bestUci: 'h2h3' };
    script({ [play(lost.fen, 'g1h1').fen()]: { cp: 9000, pv: 'd8d1' } });
    expect(await answerMove(lost, 'g1h1')).toMatchObject({ good: false, end: 'loss', next: null });

    const stale = { ...step, fen: '7k/8/5K2/6Q1/8/8/8/8 w - - 0 1', bestUci: 'g5h5' };
    script({ [play(stale.fen, 'g5g6').fen()]: { cp: 0, pv: '' } });
    expect(await answerMove({ ...stale, expectedWin: 97 }, 'g5g6')).toMatchObject({
      good: false,
      end: 'draw',
      why: ['Qg6 is stalemate, so the game is a draw.'],
    });
  });
});
