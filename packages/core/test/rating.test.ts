import { describe, expect, it } from 'vitest';
import { expectedScore, puzzleScore, rate, START_RATING } from '../src';

describe('Glicko-2 puzzle rating', () => {
  it('goes up after a solve and down after a fail, and gets surer', () => {
    const up = rate(START_RATING, 1500, 1);
    const down = rate(START_RATING, 1500, 0);
    expect(up.rating).toBeGreaterThan(1500);
    expect(down.rating).toBeLessThan(1500);
    expect(up.rating - 1500).toBeCloseTo(1500 - down.rating, 0);
    expect(up.rd).toBeLessThan(START_RATING.rd);
    expect(up.games).toBe(1);
  });

  it('solving a harder puzzle gains more; failing an easy one loses more', () => {
    expect(rate(START_RATING, 1900, 1).rating).toBeGreaterThan(rate(START_RATING, 1500, 1).rating);
    expect(rate(START_RATING, 1100, 0).rating).toBeLessThan(rate(START_RATING, 1500, 0).rating);
  });

  it('a new player moves a lot, a settled player moves a little', () => {
    const settled = { rating: 1500, rd: 60, vol: 0.06, games: 200 };
    expect(rate(START_RATING, 1500, 1).rating - 1500).toBeGreaterThan(
      5 * (rate(settled, 1500, 1).rating - 1500),
    );
  });

  it('a half score against an equal puzzle changes almost nothing', () => {
    expect(Math.abs(rate(START_RATING, 1500, 0.5).rating - 1500)).toBeLessThan(1);
  });

  it('expected score and puzzle score', () => {
    expect(expectedScore(1500, 1500)).toBeCloseTo(0.5);
    expect(expectedScore(1500, 1900)).toBeCloseTo(0.0909, 3);
    expect(puzzleScore(true, false)).toBe(1);
    expect(puzzleScore(true, true)).toBe(0.5);
    expect(puzzleScore(false, false)).toBe(0);
  });
});
