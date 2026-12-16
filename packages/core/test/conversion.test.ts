import { describe, expect, it } from 'vitest';
import { conversion, reachedWinning } from '../src/conversion';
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

describe('conversion', () => {
  it('counts winning games and how many were won', () => {
    expect(
      conversion([
        { positions: cp(0, 800), color: 'white', result: 'win' },
        { positions: cp(0, 800), color: 'white', result: 'draw' },
        { positions: cp(0, 10), color: 'white', result: 'loss' },
      ]),
    ).toEqual({ winning: 2, won: 1 });
  });
});
