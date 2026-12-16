import { describe, expect, it } from 'vitest';
import { gameAccuracy, moveAccuracy } from '../src/accuracy';
import type { PositionAnalysis } from '../src/mistakes';

const at = (...cps: number[]): PositionAnalysis[] =>
  cps.map((cp) => ({ eval: { cp }, bestUci: null }));

describe('moveAccuracy', () => {
  it('is 100 when nothing is lost', () => {
    expect(moveAccuracy(50, 50)).toBe(100);
    expect(moveAccuracy(50, 60)).toBe(100);
  });

  it('falls as the loss grows', () => {
    const small = moveAccuracy(50, 45);
    const big = moveAccuracy(50, 20);
    expect(small).toBeGreaterThan(big);
    expect(small).toBeGreaterThan(75);
    expect(big).toBeLessThan(35);
  });

  it('stays between 0 and 100', () => {
    expect(moveAccuracy(100, 0)).toBeGreaterThanOrEqual(0);
    expect(moveAccuracy(50.1, 50)).toBeLessThanOrEqual(100);
  });
});

describe('gameAccuracy', () => {
  it('gives 100 when no move lost anything', () => {
    expect(gameAccuracy(at(20, 20, 20, 20, 20, 20), 'white')).toBe(100);
  });

  it('punishes the side that blundered, not the other', () => {
    // Black blunders on ply 3: the eval jumps from +20 to +600 for White.
    const game = at(20, 20, 20, 20, 600, 600, 600, 600, 600, 600);
    const white = gameAccuracy(game, 'white')!;
    const black = gameAccuracy(game, 'black')!;
    expect(white).toBeGreaterThan(90);
    expect(black).toBeLessThan(white);
  });

  it('handles a checkmate at the end', () => {
    const game: PositionAnalysis[] = [...at(0, 0, 0, 0), { eval: { mate: 0 }, bestUci: null }];
    // Ply 4 is White to move and mated: Black (moving on ply 3) found the mate.
    expect(gameAccuracy(game, 'black')).toBe(100);
  });

  it('returns null without moves for that color', () => {
    expect(gameAccuracy(at(0), 'white')).toBeNull();
    expect(gameAccuracy(at(0, 0), 'black')).toBeNull();
  });
});
