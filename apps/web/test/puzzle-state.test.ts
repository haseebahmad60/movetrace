import { describe, expect, it } from 'vitest';
import type { Puzzle } from '@movetrace/core';
import type { QueuedPuzzle } from '../src/puzzles/puzzle-queue';
import {
  EMPTY,
  puzzleAt,
  puzzleReducer,
  type PuzzleAction,
  type PuzzleState,
} from '../src/puzzles/puzzle-state';
import type { LineStep } from '../src/puzzles/puzzles';

const puzzle = (id: string, over: Partial<Puzzle> = {}) =>
  ({ id, fen: `fen ${id}`, ply: 10, solutionUci: 'e2e4', moves: 2, ...over }) as Puzzle;
const queued = (id: string) => {
  const p = puzzle(id);
  return { id, build: () => p } as QueuedPuzzle;
};
const run = (state: PuzzleState, ...actions: PuzzleAction[]) =>
  actions.reduce(puzzleReducer, state);
const loaded = run(EMPTY, { type: 'loaded', queue: ['a', 'b', 'c'].map(queued) });

const wrong = { san: 'Nf3', close: false, inGame: false, why: ['It loses a rook.'] };
const next = { fen: 'after the reply', bestUci: 'g1f3' } as LineStep;
const outcome = { xp: 10, rating: null, schedule: 'It comes back tomorrow.' };

describe('the state of the Puzzles page (D-553)', () => {
  it('puts the first puzzle on the board', () => {
    expect(loaded).toMatchObject({ status: 'solving', index: 0, moveNo: 1 });
    expect(loaded.step?.fen).toBe('fen a');
  });

  it('plays a puzzle of two moves', () => {
    const replying = run(
      loaded,
      { type: 'moved', uci: 'e2e4' },
      { type: 'accepted', uci: 'e2e4', last: false },
    );
    expect(replying).toMatchObject({ status: 'replying', played: 'e2e4' });
    const second = run(replying, { type: 'replied', reply: 'e7e5', next });
    expect(second).toMatchObject({ status: 'solving', moveNo: 2, played: null, lastMove: 'e7e5' });
    const done = run(
      second,
      { type: 'moved', uci: 'g1f3' },
      { type: 'accepted', uci: 'g1f3', last: true },
      { type: 'finished', solved: true, clean: true },
    );
    // The player sees at once that it is right. What it was worth follows (D-636).
    expect(done).toMatchObject({ status: 'solved', streak: 1, outcome: null, problem: null });
    const saved = run(done, { type: 'saved', outcome });
    expect(saved).toMatchObject({ status: 'solved', streak: 1, outcome, problem: null });
    expect(done.line).toEqual(['e2e4', 'e7e5', 'g1f3']);
  });

  it('forgives one wrong move, and any number of moves that are nearly right', () => {
    const close = { ...wrong, close: true };
    const refuse = (move: typeof wrong): PuzzleAction[] => [
      { type: 'moved', uci: 'g1f3' },
      { type: 'refused', move },
    ];
    const twice = run(loaded, ...refuse(close), ...refuse(close));
    expect(twice).toMatchObject({ status: 'solving', wrong: 0, played: null });
    const once = run(twice, ...refuse(wrong));
    expect(once).toMatchObject({ status: 'solving', wrong: 1, played: null, refused: wrong });
    // The second one stays on the board until the result is saved.
    expect(run(once, ...refuse(wrong))).toMatchObject({ status: 'checking', wrong: 2 });
  });

  it('shows the answer while the next question is still being worked out (D-635)', () => {
    const replying = run(
      loaded,
      { type: 'moved', uci: 'e2e4' },
      { type: 'accepted', uci: 'e2e4', last: false },
    );
    const answer: PuzzleAction = { type: 'answered', reply: 'e7e5', fen: 'after the reply' };
    const answered = run(replying, answer);
    expect(answered).toMatchObject({
      status: 'replying',
      lastMove: 'e7e5',
      answered: 'after the reply',
    });
    const second = run(answered, { type: 'replied', reply: 'e7e5', next });
    expect(second).toMatchObject({ status: 'solving', moveNo: 2, answered: null, step: next });
    expect(second.line).toEqual(['e2e4', 'e7e5']);
    // An engine that broke first took the move back, so there is nothing to answer.
    const broken = run(replying, { type: 'engineFailed' });
    expect(run(broken, answer)).toBe(broken);
    expect(run(answered, { type: 'engineFailed' })).toMatchObject({ answered: null });
  });

  it('takes the move back when the engine breaks', () => {
    const second = run(
      loaded,
      { type: 'accepted', uci: 'e2e4', last: false },
      { type: 'replied', reply: 'e7e5', next },
    );
    const broken = run(
      second,
      { type: 'moved', uci: 'g1f3' },
      { type: 'accepted', uci: 'g1f3', last: false },
      { type: 'engineFailed' },
    );
    expect(broken).toMatchObject({ status: 'solving', played: null, wrong: 0, step: next });
    expect(broken.line).toEqual(['e2e4', 'e7e5']);
    expect(broken.problem).toMatch(/couldn't check/);
  });

  it('ends the row of clean solves after a hint, and says when nothing was saved', () => {
    const clean: PuzzleAction = { type: 'finished', solved: true, clean: true };
    const helped = run(loaded, clean, { type: 'next', session: false }, { type: 'hinted' });
    expect(helped).toMatchObject({ streak: 1, hint: 'e2', helped: true });
    const after = run(
      helped,
      { type: 'finished', solved: true, clean: false },
      { type: 'saved', outcome: null },
    );
    expect(after.streak).toBe(0);
    expect(after.problem).toMatch(/couldn't be saved/);
  });

  it('leaves nothing of a puzzle behind for the next one', () => {
    const used = run(
      loaded,
      { type: 'hinted' },
      { type: 'moved', uci: 'g1f3' },
      { type: 'refused', move: wrong },
      { type: 'finished', solved: false, clean: false },
      { type: 'saved', outcome },
      { type: 'next', session: false },
    );
    const fresh = run(loaded, { type: 'next', session: false });
    expect(used).toEqual(fresh);
    expect(fresh.step?.fen).toBe('fen b');
  });

  it('ends a session after its last puzzle, and only a session', () => {
    const last = { ...loaded, index: 2 };
    expect(run(last, { type: 'next', session: true })).toMatchObject({ ended: true, step: null });
    expect(run(last, { type: 'next', session: false }).ended).toBe(false);
  });

  it('starts a prepared puzzle over, but not when it is only the next one', () => {
    const solving = run(loaded, { type: 'accepted', uci: 'e2e4', last: false });
    const ahead = run(solving, { type: 'prepared', puzzle: puzzle('b', { moves: 5 }) });
    expect(ahead.step).toBe(solving.step);
    expect(puzzleAt(ahead, 1)?.moves).toBe(5);
    const here = run(loaded, { type: 'prepared', puzzle: puzzle('a', { solutionUci: 'd2d4' }) });
    expect(here.step?.bestUci).toBe('d2d4');
  });

  it('drops an unclear puzzle without disturbing the one on the board (D-550)', () => {
    const solving = run(loaded, { type: 'hinted' });
    const ahead = run(solving, { type: 'dropped', id: 'b' });
    expect(ahead.helped).toBe(true);
    expect(ahead.queue?.map((q) => q.id)).toEqual(['a', 'c']);
    const here = run(solving, { type: 'dropped', id: 'a' });
    expect(here).toMatchObject({ helped: false, index: 0 });
    expect(here.step?.fen).toBe('fen b');
  });
});
