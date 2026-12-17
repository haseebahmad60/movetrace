import { describe, expect, it } from 'vitest';
import {
  estimatePuzzleRating,
  expectedScore,
  migrateOldRating,
  onCurrentScale,
  PUZZLE_RATING_MIN,
  puzzleScore,
  rate,
  SEEDED_RD,
  START_RATING,
  startRating,
  type FirstAttempt,
  type Rating,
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

describe('migrateOldRating (D-075)', () => {
  const old = (games: number, rating = 1450): Rating => ({ rating, rd: 90, vol: 0.06, games });
  /** n first attempts at puzzles near `level`, solving the easier half. */
  const firsts = (n: number, level: number, unknown = 0): FirstAttempt[] =>
    Array.from({ length: n }, (_, i) => ({
      solved: i % 2 === 0,
      puzzleRating: i < unknown ? null : level + (i % 2 === 0 ? -100 : 100),
    }));

  it('rebuilds a mature old rating from its first attempts on the new scale', () => {
    for (const level of [600, 1200, 2000]) {
      const start = startRating([level]);
      const r = migrateOldRating(old(40), start, firsts(40, level), 7);
      expect(Math.abs(r.rating - level)).toBeLessThan(150);
      expect(r.games).toBe(40);
      expect(r.migration).toMatchObject({ method: 'replayed', replayed: 40, unknown: 0, at: 7 });
      expect(r.migration!.from).toEqual({ rating: 1450, rd: 90, vol: 0.06, games: 40 });
      expect(onCurrentScale(r)).toBe(true);
    }
  });

  it('rebuilds a young old rating the same way', () => {
    const r = migrateOldRating(old(5), startRating([600]), firsts(5, 600), 1);
    expect(r.migration!.method).toBe('replayed');
    expect(r.rating).toBeLessThan(900);
  });

  it('with no game ratings, replays from the neutral start', () => {
    const r = migrateOldRating(old(30), START_RATING, firsts(30, 1500), 1);
    expect(r.migration!.method).toBe('replayed');
    expect(Math.abs(r.rating - 1500)).toBeLessThan(150);
    expect(r.seededFrom).toBeNull();
  });

  it('skips first attempts whose puzzle is gone, if most are still known', () => {
    const r = migrateOldRating(old(40), startRating([1200]), firsts(40, 1200, 5), 1);
    expect(r.migration).toMatchObject({ method: 'replayed', replayed: 35, unknown: 5 });
    expect(r.games).toBe(35);
  });

  it('keeps the old value but widens it when too many puzzles are gone', () => {
    const r = migrateOldRating(old(40, 1320), startRating([600]), firsts(40, 600, 20), 1);
    expect(r).toMatchObject({ rating: 1320, rd: SEEDED_RD, games: 40 });
    expect(r.migration).toMatchObject({ method: 'widened', replayed: 0, unknown: 20 });
    expect(onCurrentScale(r)).toBe(true);
  });

  it('widens when there are no attempts to replay at all', () => {
    const r = migrateOldRating(old(30, 1500), startRating([1200]), [], 1);
    expect(r.migration!.method).toBe('widened');
    expect(r.rating).toBe(1500);
  });

  it('a migrated rating stays marked after more puzzles are rated', () => {
    const r = migrateOldRating(old(30, 1320), startRating([600]), [], 1);
    const next = rate(r, 700, 1);
    expect(next.migration).toEqual(r.migration);
    expect(onCurrentScale(next)).toBe(true);
    expect(onCurrentScale(old(30))).toBe(false);
    expect(onCurrentScale(startRating([900]))).toBe(true);
  });
});
