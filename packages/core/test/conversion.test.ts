import { describe, expect, it } from 'vitest';
import { reachedWinning, slippedWin } from '../src/conversion';
import type { PositionAnalysis } from '../src/mistakes';

const cp = (...values: number[]): PositionAnalysis[] =>
  values.map((v) => ({ eval: { cp: v }, bestUci: null }));

describe('reachedWinning', () => {
  it('sees a big advantage for the right side', () => {
    expect(reachedWinning(cp(0, 50, 600), 'white')).toBe(true);
    expect(reachedWinning(cp(0, 50, 600), 'black')).toBe(false);
    expect(reachedWinning(cp(0, -700), 'black')).toBe(true);
  });

  it('counts a mate on the board for the winner', () => {
    const mated: PositionAnalysis[] = [
      ...cp(0),
      { eval: { mate: 0 }, bestUci: null }, // ply 1: Black to move and mated
    ];
    expect(reachedWinning(mated, 'white')).toBe(true);
    expect(reachedWinning(mated, 'black')).toBe(false);
  });
});

const slip = (...args: Parameters<typeof slippedWin>) => slippedWin(...args)?.slip;
const from = (...args: Parameters<typeof slippedWin>) => slippedWin(...args)?.from;

describe('the move that let a win slip (D-510)', () => {
  it('finds the last own move that gave a win away', () => {
    // Ply 2 throws it away, Black gives it back on ply 3, ply 4 throws it away again.
    expect(slip(cp(0, 0, 600, 0, 600, 20, 0), 'white')).toBe(4);
  });

  it('looks at the own moves only', () => {
    // Just at the border: the evaluation drops on Black's own move, after White's slip.
    expect(slip(cp(600, 0, 0, 400, 300, 0), 'white')).toBe(0);
  });

  it('sees it for Black, and when Black moved first', () => {
    expect(slip(cp(0, -600, 0, 0), 'black')).toBe(1);
    expect(slip(cp(-600, 0, 0), 'black', 'black')).toBe(0);
  });

  it('gives the last move of a game that ended while winning', () => {
    expect(slip(cp(0, 600, 600, 600), 'white')).toBe(2);
  });

  it('is null when the player was never winning', () => {
    expect(slippedWin(cp(0, 100, -600), 'white')).toBeNull();
  });

  it('skips a small step over the line, and names the move that cost the win (D-525)', () => {
    // 81% to 79% on ply 0, and 78% to 52% on ply 2.
    expect(slip(cp(400, 360, 350, 20, 0), 'white')).toBe(2);
    // It never got below 70%, so the small step is all there is.
    expect(slip(cp(400, 360, 350, 340, 330), 'white')).toBe(0);
  });
});

describe('where to play on from (D-525)', () => {
  it('starts up to three own moves before the slip', () => {
    expect(slippedWin(cp(...Array<number>(9).fill(600), 0, 0), 'white')).toEqual({
      slip: 8,
      from: 2,
    });
    expect(from(cp(0, 0, 600, 600, 600, 0), 'white')).toBe(2);
    // One move only: Black's blunder on ply 1 was answered with one.
    expect(from(cp(0, 0, 600, 0), 'white')).toBe(2);
  });

  it('never goes back over a moment without the win', () => {
    // White slipped on ply 2 already, and Black gave it back.
    expect(from(cp(600, 600, 600, 300, 600, 600, 600, 0), 'white')).toBe(4);
  });

  it('starts on the own turn in a game that ended while winning', () => {
    // The last winning position is Black's turn.
    expect(from(cp(0, 0, 600, 600), 'white')).toBe(2);
    expect(from(cp(0, 0, 600, 600, 600), 'white')).toBe(2);
    // Winning only while the other side was to move: there is nothing to play.
    expect(slippedWin(cp(0, 390, 370), 'white')).toEqual({ slip: 1, from: null });
  });
});
