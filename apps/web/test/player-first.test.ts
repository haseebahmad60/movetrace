import { afterEach, describe, expect, it } from 'vitest';
import { Engine, type EngineOptions, type WorkerLike } from '../src/engine/engine';
import { playerTouched } from '../src/engine/player-first';
import {
  checkPosition,
  puzzleEngine,
  setPuzzleEngine,
  thinkAhead,
} from '../src/puzzles/check-engine';
import { judgeMove, nextStep, play, prepareStep, type LineStep } from '../src/puzzles/puzzles';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const settle = (ms = 5) => new Promise((r) => setTimeout(r, ms));

/** An engine that searches until the test lets it finish, or until it is told to stop. */
function slowEngine(worksFor?: EngineOptions['worksFor']) {
  const searched: string[] = [];
  let running = false;
  let fen = '';
  const say = (data: string) => worker.onmessage?.({ data } as MessageEvent<string>);
  const finish = (cp = 20, depth = 16) => {
    if (!running) return;
    say(`info depth ${depth} score cp ${cp} nodes 1 pv e7e5`);
    if (!running) return;
    running = false;
    say('bestmove e7e5');
  };
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    terminate() {},
    postMessage(cmd) {
      if (cmd === 'uci') queueMicrotask(() => say('uciok'));
      if (cmd === 'isready') queueMicrotask(() => say('readyok'));
      if (cmd.startsWith('position fen ')) fen = cmd.slice(13);
      if (cmd.startsWith('go')) {
        running = true;
        searched.push(fen);
      }
      if (cmd === 'stop' && running) {
        running = false;
        queueMicrotask(() => say('bestmove a7a6'));
      }
    },
  };
  return {
    engine: new Engine({ createWorker: () => worker, worksFor }),
    searched,
    say,
    finish,
  };
}

describe('the player goes first (D-633)', () => {
  it('stops a background search while the player waits, and does it again after', async () => {
    const analysis = slowEngine('background');
    const puzzle = slowEngine('player');
    const answer = analysis.engine.analyze(START, 14);
    await settle();
    expect(analysis.searched).toHaveLength(1);
    const check = puzzle.engine.analyze(START, 16);
    await settle(150);
    // Stopped, and not started again while the player waits.
    expect(analysis.searched).toHaveLength(1);
    puzzle.finish();
    await check;
    await settle(150);
    expect(analysis.searched).toHaveLength(2);
    analysis.finish();
    // The full answer, not the one it had when it was stopped.
    expect((await answer).bestUci).toBe('e7e5');
  });

  it('rests while the page is touched, and ends at once when it is stopped', async () => {
    const { engine, searched } = slowEngine('background');
    playerTouched();
    const answer = engine.analyze(START, 14).catch((e: Error) => e.message);
    await settle(20);
    expect(searched).toHaveLength(0);
    engine.terminate();
    expect(await answer).toMatch(/stopped/);
  });

  it('leaves the engine that the player looks at alone', async () => {
    const { engine, finish } = slowEngine();
    const answer = engine.analyze(START, 18);
    await settle();
    playerTouched();
    finish();
    expect((await answer).bestUci).toBe('e7e5');
  });
});

describe('answers that are ready before the player moves (D-635)', () => {
  afterEach(() => setPuzzleEngine(null));
  const step: LineStep = { fen: START, ply: 0, bestUci: 'e2e4', expectedWin: 50 };
  const after = (uci: string) => play(START, uci).fen();

  it('searches the next question while the player thinks, and only once', async () => {
    const e = slowEngine('player');
    setPuzzleEngine(e.engine);
    const line = { ...step, line: ['e2e4', 'e7e5', 'g1f3'] };
    const end = prepareStep(line, 1, 2);
    await settle();
    const question = play(after('e2e4'), 'e7e5').fen();
    expect(e.searched).toEqual([question]);
    // The player moves before it is done: the same search goes on, and the reply shows at once.
    const replies: string[] = [];
    const next = nextStep(line, 'e2e4', 1, 2, { onReply: (reply) => replies.push(reply) });
    expect(replies).toEqual(['e7e5']);
    end();
    await settle();
    e.finish();
    await settle();
    e.finish();
    expect((await next)?.reply).toBe('e7e5');
    expect(e.searched.filter((f) => f === question)).toHaveLength(1);
  });

  it('gives way to another move, and forgets the half answer', async () => {
    const e = slowEngine('player');
    setPuzzleEngine(e.engine);
    thinkAhead((search) => search(after('e2e4')));
    await settle();
    const verdict = judgeMove(step, 'd2d4');
    await settle();
    expect(e.searched).toEqual([after('e2e4'), after('d2d4')]);
    e.finish(0);
    expect(await verdict).toEqual({ correct: true });
    const again = checkPosition(after('e2e4'));
    await settle();
    expect(e.searched).toHaveLength(3);
    e.finish();
    await again;
    expect(puzzleEngine()).toBe(e.engine);
  });

  it('stops early at a clear blunder, and not at a small mistake (D-634)', async () => {
    const e = slowEngine('player');
    setPuzzleEngine(e.engine);
    const blunder = judgeMove(step, 'g2g4');
    await settle();
    e.say('info depth 11 score cp 900 nodes 1 pv e7e5');
    await settle();
    e.say('info depth 12 score cp 900 nodes 1 pv e7e5');
    expect(await blunder).toMatchObject({ correct: false, close: false });
    const mistake = judgeMove(step, 'f2f3');
    await settle();
    e.say('info depth 12 score cp 150 nodes 1 pv e7e5');
    await settle();
    // Only the end of the search counts here.
    e.finish(20);
    expect(await mistake).toEqual({ correct: true });
  });
});
