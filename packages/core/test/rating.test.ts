import { describe, expect, it } from 'vitest';
import {
  estimatePuzzleRating,
  expectedScore,
  PUZZLE_RATING_MIN,
  puzzleScore,
  rate,
  SEEDED_RD,
  START_RATING,
  startRating,
} from '../src';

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

describe('puzzle rating scale (D-058)', () => {
  const levels = [600, 1200, 1500, 2000];

  it('starts from the median of the game ratings, with a narrower deviation', () => {
    expect(startRating([1180, 1200, 1250, null, 3000])).toMatchObject({
      rating: 1225,
      rd: SEEDED_RD,
      games: 0,
      seededFrom: 1225,
    });
    expect(startRating([])).toEqual(START_RATING);
    expect(startRating([null, null])).toEqual(START_RATING);
  });

  it.each(levels)('a %i player starts on the same scale as their puzzles', (level) => {
    const start = startRating(Array.from({ length: 20 }, (_, i) => level - 50 + i * 5));
    const plain = estimatePuzzleRating(simple(60), [], level);
    const long = estimatePuzzleRating(simple(90), ['quietMove', 'sacrifice'], level);
    const mateIn1 = estimatePuzzleRating(simple(60), ['mateIn1', 'capture'], level);
    expect(Math.abs(start.rating - level)).toBeLessThan(30);
    expect(plain).toBe(level);
    expect(long).toBeGreaterThan(level);
    expect(long - level).toBeLessThanOrEqual(700);
    expect(mateIn1).toBeLessThan(level);
    expect(mateIn1).toBeGreaterThanOrEqual(PUZZLE_RATING_MIN);
  });

  it.each(levels)('a %i player gets a sensible rating after a handful of puzzles', (level) => {
    // Five of their own puzzles near their level: three solved, two failed.
    let r = startRating([level]);
    for (const [puzzle, score] of [
      [level + 100, 1],
      [level, 0],
      [level + 120, 1],
      [level - 80, 0],
      [level + 60, 1],
    ] as const)
      r = rate(r, puzzle, score);
    expect(Math.abs(r.rating - level)).toBeLessThan(150);
    // Even five misses in a row don't drop a player more than about 400 points.
    let bad = startRating([level]);
    for (let i = 0; i < 5; i++) bad = rate(bad, level, 0);
    expect(level - bad.rating).toBeLessThan(450);
    expect(bad.rating).toBeLessThan(level);
  });

  it('the old 1500 start was far off for a 600 player; the new start is not', () => {
    const puzzle = estimatePuzzleRating(simple(60), [], 600);
    // Old model: a 600 player starts at 1500 and solving a 600 puzzle barely moves them.
    const old = rate(START_RATING, puzzle, 1);
    expect(old.rating).toBeGreaterThan(1450);
    const now = rate(startRating([600]), puzzle, 1);
    expect(Math.abs(now.rating - 600)).toBeLessThan(150);
  });

  it('keeps where the rating started through updates', () => {
    expect(rate(startRating([900]), 900, 1).seededFrom).toBe(900);
  });
});

function simple(winBefore: number) {
  return { fenBefore: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', bestUci: 'e2e4', winBefore };
}
