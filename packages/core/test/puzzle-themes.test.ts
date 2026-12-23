import { describe, expect, it } from 'vitest';
import {
  estimatePuzzleRating,
  filterFromParams,
  filterToParams,
  matchesFilter,
  heldGains,
  ideaLength,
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

  it('a winning position with no clear gain asks for three good moves', () => {
    const m = mistake({ winBefore: 90 });
    expect(maxPuzzleMoves(m)).toBe(3);
    expect(puzzleFromMistake(m).moves).toBe(3);
    expect(puzzleThemes(m)).toContain('long');
  });

  it('difficulty grows with the same length the puzzle uses', () => {
    const one = estimatePuzzleRating(mistake({ winBefore: 60 }), [], 1500);
    const two = estimatePuzzleRating(mistake({ winBefore: 75 }), [], 1500);
    const three = estimatePuzzleRating(mistake({ winBefore: 90 }), [], 1500);
    expect(one).toBe(1500);
    expect(two).toBe(1620);
    expect(three).toBe(1740);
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

describe('ideaLength: a puzzle runs to the move that wins the material (D-170)', () => {
  // Nc7+ forks the king on e8 and the rook on a8.
  const FORK = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
  const forkLine = ['b5c7', 'e8d7', 'c7a8', 'd7d6'];

  it('a fork takes two moves: the check and the rook', () => {
    expect(heldGains(FORK, forkLine)).toEqual([0, 5]);
    expect(ideaLength(FORK, forkLine)).toBe(2);
    // Even in an equal position, where a puzzle used to stop after the first move.
    const m = mistake({ fenBefore: FORK, bestUci: 'b5c7', bestLine: forkLine, winBefore: 55 });
    expect(maxPuzzleMoves(m)).toBe(2);
    expect(puzzleFromMistake(m)).toMatchObject({ moves: 2, line: forkLine });
  });

  it('a piece taken for free is one move, however winning the position is', () => {
    const fen = '4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1';
    const line = ['d1d5', 'e8e7', 'e1e2', 'e7e6'];
    expect(ideaLength(fen, line)).toBe(1);
    expect(
      maxPuzzleMoves(mistake({ fenBefore: fen, bestUci: 'd1d5', bestLine: line, winBefore: 95 })),
    ).toBe(1);
  });

  it('a trade wins nothing, also when the line stops before the recapture', () => {
    const fen = '3rk3/8/8/8/8/8/8/3RK3 w - - 0 1';
    expect(ideaLength(fen, ['d1d8', 'e8d8'])).toBeNull();
    expect(ideaLength(fen, ['d1d8'])).toBeNull();
  });

  it('a piece that is won back a move later was not won', () => {
    // Qxe4 takes a knight, but after the check Ra1+ the bishop takes the queen.
    const fen = 'r5k1/7b/8/8/4n3/7P/4QPP1/6K1 w - - 0 1';
    const line = ['e2e4', 'a8a1', 'g1h2', 'h7e4'];
    expect(heldGains(fen, line)).toEqual([-6, -6]);
    expect(ideaLength(fen, line)).toBeNull();
  });

  it('a lone pawn at the end of the line is not the idea', () => {
    const fen = '4k3/7p/8/8/8/8/8/R3K3 w - - 0 1';
    const late = ['a1a2', 'e8e7', 'a2h2', 'e7e6', 'h2h7', 'e6e5'];
    expect(ideaLength(fen, late)).toBeNull();
    expect(ideaLength(fen, ['a1a7', 'e8f8', 'a7h7', 'f8e8'])).toBe(2);
  });

  it('a mistake without a stored line falls back on the win chance', () => {
    expect(puzzleFromMistake(mistake({ winBefore: 75 }))).toMatchObject({ moves: 2, line: [] });
  });
});
