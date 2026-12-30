import { describe, expect, it } from 'vitest';
import { MAX_PRACTICE_DONE } from '../src/practice';
import { seededRng } from '../src/random';
import { START_RATING, type Rating } from '../src/rating';
import { mergeResults, type TrainingResults } from '../src/results';

/* Two devices, one player (D-629). */

const rating = (more: Partial<Rating>): Rating => ({ ...START_RATING, ...more });
const drill = (clean: number, lastAt: number, doneAt: number | null = null) => ({
  clean,
  rounds: 1,
  firstAt: 1,
  lastAt,
  doneAt,
});

describe('mergeResults', () => {
  it('keeps what only one device has', () => {
    const laptop = { drills: { x: drill(1, 10) }, winBacks: { g: { at: 5, clean: true } } };
    const phone = { drills: { y: drill(2, 20) } };
    expect(mergeResults(laptop, phone)).toEqual({
      drills: { x: drill(1, 10), y: drill(2, 20) },
      winBacks: { g: { at: 5, clean: true } },
    });
    expect(mergeResults({}, {})).toEqual({});
    expect(mergeResults({ drills: {} }, laptop)).toEqual(laptop);
    expect(mergeResults({ drills: {} }, { lichess: {} })).toEqual({});
  });

  it('counts the clean rounds of the newer drill, and never takes back a finished one', () => {
    const laptop = { x: { clean: 3, rounds: 5, firstAt: 10, lastAt: 50, doneAt: 50 } };
    const phone = { x: { clean: 1, rounds: 2, firstAt: 20, lastAt: 80, doneAt: null } };
    expect(mergeResults({ drills: laptop }, { drills: phone }).drills).toEqual({
      x: { clean: 1, rounds: 5, firstAt: 10, lastAt: 80, doneAt: 50 },
    });
  });

  it('lets the last round stand in for the first one of an old drill', () => {
    const old = { x: { clean: 1, rounds: 1, lastAt: 30, doneAt: null } };
    expect(mergeResults({ drills: old }, { drills: { x: drill(2, 40) } }).drills!.x!.firstAt).toBe(
      1,
    );
    expect(mergeResults({ drills: old }, { drills: old }).drills!.x!.firstAt).toBe(30);
  });

  it('keeps a game won back clean, and one that never was a win', () => {
    const laptop = { a: { at: 50, clean: true }, b: { at: 50, clean: false } };
    const phone = { a: { at: 80, clean: false }, b: { at: 0, clean: true } };
    expect(mergeResults({ winBacks: laptop }, { winBacks: phone }).winBacks).toEqual({
      a: { at: 80, clean: true },
      b: { at: 0, clean: true },
    });
  });

  it('takes the last try at a Lichess puzzle', () => {
    const missed = { p: { at: 10, solved: false } };
    const solved = { p: { at: 20, solved: true } };
    expect(mergeResults({ lichess: solved }, { lichess: missed }).lichess).toEqual(solved);
  });

  it('takes the rating with more puzzles behind it, not the higher one', () => {
    const laptop = { puzzles: rating({ rating: 1210, games: 250 }) };
    const phone = {
      puzzles: rating({ rating: 1480, games: 4 }),
      lichess: rating({ rating: 1700, games: 9 }),
    };
    expect(mergeResults({ ratings: phone }, { ratings: laptop }).ratings).toEqual({
      puzzles: laptop.puzzles,
      lichess: phone.lichess,
    });
  });

  it('never goes back to a rating on the old scale (D-058)', () => {
    const { seededFrom: _, ...old } = rating({ rating: 1900, games: 900 });
    const now = rating({ rating: 1200, games: 3 });
    expect(mergeResults({ ratings: { puzzles: old } }, { ratings: { puzzles: now } })).toEqual({
      ratings: { puzzles: now },
    });
  });

  it('keeps the newest when there are too many', () => {
    const puzzles = (from: number) =>
      Object.fromEntries(
        Array.from({ length: 2000 }, (_, i) => [`p${from + i}`, { at: from + i, solved: true }]),
      );
    const { lichess } = mergeResults({ lichess: puzzles(1) }, { lichess: puzzles(2001) });
    expect(Object.keys(lichess!)).toHaveLength(MAX_PRACTICE_DONE);
    expect(lichess!.p1000).toBeUndefined();
    expect(lichess!.p1001).toBeDefined();
  });
});

describe('the order of the devices', () => {
  const rng = seededRng(629);
  const upTo = (n: number) => Math.floor(rng() * n);
  /** Few keys and few moments, so the same key and the same moment come up often. */
  function randomResults(): TrainingResults {
    const some = <T>(make: () => T, keys = ['a', 'b', 'c', 'd']) =>
      Object.fromEntries(keys.filter(() => rng() < 0.6).map((key) => [key, make()]));
    const all: TrainingResults = {
      drills: some(() => ({
        clean: upTo(4),
        rounds: 1 + upTo(5),
        firstAt: 1 + upTo(4),
        lastAt: 4 + upTo(4),
        doneAt: rng() < 0.5 ? null : 4 + upTo(4),
      })),
      winBacks: some(() => ({ at: upTo(4), clean: rng() < 0.5 })),
      lichess: some(() => ({ at: 1 + upTo(4), solved: rng() < 0.5 })),
      ratings: some(
        () => rating({ games: upTo(4), rating: 1000 + upTo(3), rd: 50 + upTo(2) }),
        ['puzzles', 'lichess'],
      ),
    };
    return Object.fromEntries(
      Object.entries(all).filter(([, some]) => rng() < 0.8 && Object.keys(some).length),
    );
  }

  it('makes no difference, and sending something twice changes nothing', () => {
    for (let i = 0; i < 2000; i++) {
      const [a, b, c] = [randomResults(), randomResults(), randomResults()];
      const ab = mergeResults(a, b);
      expect(mergeResults(b, a)).toEqual(ab);
      expect(mergeResults(mergeResults(a, b), c)).toEqual(mergeResults(a, mergeResults(b, c)));
      expect(mergeResults(ab, b)).toEqual(ab);
      expect(mergeResults(a, a)).toEqual(a);
    }
  });
});
