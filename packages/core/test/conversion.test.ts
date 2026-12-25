import { describe, expect, it } from 'vitest';
import { reachedWinning, slipPly } from '../src/conversion';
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

describe('slipPly (D-510)', () => {
  it('finds the last own move that gave a win away', () => {
    // Ply 2 throws it away, Black gives it back on ply 3, ply 4 throws it away again.
    expect(slipPly(cp(0, 0, 600, 0, 600, 20, 0), 'white')).toBe(4);
  });

  it('looks at the own moves only', () => {
    // Just at the border: the evaluation drops on Black's own move, after White's slip.
    expect(slipPly(cp(600, 0, 0, 400, 300, 0), 'white')).toBe(0);
  });

  it('sees it for Black, and when Black moved first', () => {
    expect(slipPly(cp(0, -600, 0, 0), 'black')).toBe(1);
    expect(slipPly(cp(-600, 0, 0), 'black', 'black')).toBe(0);
  });

  it('gives the last move of a game that ended while winning', () => {
    expect(slipPly(cp(0, 600, 600, 600), 'white')).toBe(2);
  });

  it('is null when the player was never winning', () => {
    expect(slipPly(cp(0, 100, -600), 'white')).toBeNull();
  });
});
