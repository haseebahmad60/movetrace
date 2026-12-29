import { lineSteps } from '@movetrace/core';
import { describe, expect, it } from 'vitest';
import { fenAt, lineHere, yourMoves, yourSide } from '../src/board/line-walk';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const best = { start: START, steps: lineSteps(START, ['e2e4', 'e7e5', 'g1f3']) };
const game = { start: START, steps: lineSteps(START, ['g2g4', 'e7e5', 'f2f3', 'd8h4']) };

describe('playing a line yourself', () => {
  it('gives you the side that starts, and counts only your moves', () => {
    expect(yourSide(best)).toBe('white');
    expect(yourMoves(best)).toBe(2);
    expect(yourMoves(best, 2)).toBe(1);
    const black = { start: best.steps[0]!.fen, steps: best.steps.slice(1) };
    expect(yourSide(black)).toBe('black');
    expect(yourMoves(black)).toBe(1);
  });

  it('knows the position after each move', () => {
    expect(fenAt(best, 0)).toBe(START);
    expect(fenAt(best, 3)).toBe(best.steps[2]!.fen);
  });

  it('lets the move choose between two lines from the same position', () => {
    expect(lineHere([best, game], START, 'g2g4')).toEqual({ line: game, done: 0 });
    expect(lineHere([best, game], START, 'e2e4')).toEqual({ line: best, done: 0 });
    // A move of neither line belongs to the first one, where it is then refused.
    expect(lineHere([best, game], START, 'a2a3')).toEqual({ line: best, done: 0 });
  });

  it('goes on from the middle of a line, and not from its end', () => {
    expect(lineHere([best, game], game.steps[1]!.fen)).toEqual({ line: game, done: 2 });
    expect(lineHere([best, game], best.steps[2]!.fen)).toBeNull();
    expect(lineHere([], START)).toBeNull();
  });
});
