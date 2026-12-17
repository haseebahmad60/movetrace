import { describe, expect, it } from 'vitest';
import {
  estimatePuzzleRating,
  filterFromParams,
  filterToParams,
  matchesFilter,
  mateLength,
  maxPuzzleMoves,
  puzzleFromMistake,
  puzzleThemes,
  type Mistake,
} from '../src';

function mistake(p: Partial<Mistake>): Mistake {
  return {
    gameId: 'g',
    ply: 20,
    fenBefore: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1',
    playedSan: 'Kd1',
    playedUci: 'e1d1',
    bestUci: 'e2e4',
    kind: 'mistake',
    winBefore: 60,
    winAfter: 40,
    drop: 20,
    phase: 'endgame',
    clockSeconds: null,
    positionKey: 'p',
    structureKey: 's',
    motifs: [],
    ...p,
  };
}

const backRank = mistake({
  fenBefore: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
  bestUci: 'a1a8',
  bestLine: ['a1a8'],
  winBefore: 100,
  motifs: ['missed_mate', 'back_rank'],
  kind: 'missed_win',
});

const ladder = mistake({
  fenBefore: '7k/8/8/8/8/8/1R6/R3K3 w - - 0 1',
  bestUci: 'a1a7',
  bestLine: ['a1a7', 'h8g8', 'b2b8'],
  winBefore: 100,
  kind: 'missed_win',
});

describe('mateLength', () => {
  it('counts the player moves to mate along the best line', () => {
    expect(mateLength(backRank)).toBe(1);
    expect(mateLength(ladder)).toBe(2);
    expect(mateLength(mistake({}))).toBeNull();
  });
});

describe('puzzleThemes', () => {
  it('names mate in one, the back rank and the check', () => {
    const t = puzzleThemes(backRank);
    expect(t).toEqual(expect.arrayContaining(['mate', 'mateIn1', 'back_rank', 'check', 'short']));
    expect(t).not.toContain('missed_mate');
    expect(t).not.toContain('crushing');
  });

  it('a mate in two that starts with a quiet move is mate in 2 and long', () => {
    const t = puzzleThemes(ladder);
    expect(t).toEqual(expect.arrayContaining(['mate', 'mateIn2', 'long']));
    expect(t).not.toContain('quietMove');
  });

  it('finds a promotion and judges the advantage', () => {
    const t = puzzleThemes(
      mistake({ fenBefore: '8/P6k/8/8/8/8/8/K7 w - - 0 1', bestUci: 'a7a8q', winBefore: 95 }),
    );
    expect(t).toEqual(expect.arrayContaining(['promotion', 'crushing', 'endgame']));
  });

  it('a pawn push with nothing forcing is a quiet move', () => {
    expect(puzzleThemes(mistake({}))).toEqual(
      expect.arrayContaining(['quietMove', 'equality', 'short']),
    );
  });
});

describe('puzzle length: one rule everywhere (D-057)', () => {
  const mateIn3 = mistake({
    fenBefore: '8/8/6k1/8/8/8/R7/1R4K1 w - - 0 1',
    bestUci: 'a2a6',
    bestLine: ['a2a6', 'g6g7', 'b1b7', 'g7g8', 'a6a8'],
    winBefore: 100,
    kind: 'missed_win',
  });

  it('one move for an ordinary position', () => {
    const m = mistake({ winBefore: 60 });
    expect(maxPuzzleMoves(m)).toBe(1);
    expect(puzzleThemes(m)).toContain('short');
    expect(puzzleFromMistake(m).moves).toBe(1);
  });

  it('two moves for a good position', () => {
    const m = mistake({ winBefore: 75 });
    expect(maxPuzzleMoves(m)).toBe(2);
    expect(puzzleThemes(m)).toContain('long');
  });

  it('a forced mate runs to the mate: mate in 1, 2 and 3', () => {
    expect(maxPuzzleMoves(backRank)).toBe(1);
    expect(maxPuzzleMoves(ladder)).toBe(2);
    expect(maxPuzzleMoves(mateIn3)).toBe(3);
    expect(puzzleThemes(mateIn3)).toEqual(expect.arrayContaining(['mateIn3', 'long']));
    expect(puzzleFromMistake(mateIn3).moves).toBe(3);
  });

  it('a five-move conversion is labeled long everywhere, not as three moves', () => {
    const m = mistake({ winBefore: 90 });
    expect(maxPuzzleMoves(m)).toBe(5);
    expect(puzzleFromMistake(m).moves).toBe(5);
    expect(puzzleThemes(m)).toContain('veryLong');
    expect(puzzleThemes(m)).not.toContain('long');
  });

  it('difficulty grows with the same length the puzzle uses', () => {
    const one = estimatePuzzleRating(mistake({ winBefore: 60 }), [], 1500);
    const two = estimatePuzzleRating(mistake({ winBefore: 75 }), [], 1500);
    const five = estimatePuzzleRating(mistake({ winBefore: 90 }), [], 1500);
    expect(one).toBe(1500);
    expect(two).toBe(1620);
    expect(five).toBe(1860);
  });
});

describe('estimatePuzzleRating', () => {
  it('starts near the game rating, easier for mate in one, harder for long mates', () => {
    const one = estimatePuzzleRating(backRank, puzzleThemes(backRank), 1200);
    const two = estimatePuzzleRating(ladder, puzzleThemes(ladder), 1200);
    expect(one).toBeLessThan(1200);
    expect(two).toBeGreaterThan(1200);
    expect(estimatePuzzleRating(ladder, [], null)).toBe(1620);
    expect(estimatePuzzleRating(ladder, [], null, 900)).toBe(1020);
  });

  it('puzzleFromMistake carries themes, rating and length', () => {
    const p = puzzleFromMistake(ladder, 1400);
    expect(p.themes).toContain('mateIn2');
    expect(p.moves).toBe(2);
    expect(p.rating).toBeGreaterThan(1400);
  });
});

const params_ = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });

describe('theme filter', () => {
  it('matches by theme and round-trips through the address bar', () => {
    expect(matchesFilter(ladder, { theme: 'mateIn2' })).toBe(true);
    expect(matchesFilter(backRank, { theme: 'mateIn2' })).toBe(false);
    const params = filterToParams({ theme: 'mateIn2' });
    expect(filterFromParams(params_(params))).toEqual({ theme: 'mateIn2' });
    expect(filterFromParams(params_({ theme: 'nonsense' }))).toEqual({});
  });
});
