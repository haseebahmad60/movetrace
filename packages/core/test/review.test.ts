import { describe, expect, it } from 'vitest';
import { pliesFromPgn } from '../src/game';
import {
  aboutOpponent,
  changedVerdicts,
  isSacrifice,
  reviewGame,
  type ReviewPosition,
} from '../src/review';

// 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6?? 4. Qxf7#
const PLIES = pliesFromPgn('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0');
const POSITIONS: ReviewPosition[] = [
  { eval: { cp: 30 }, bestUci: 'e2e4' },
  { eval: { cp: 30 }, bestUci: 'e7e5' },
  { eval: { cp: 30 }, bestUci: 'g1f3' },
  {
    eval: { cp: -120 },
    bestUci: 'b8c6',
    pv: ['b8c6', 'g1f3'],
    second: { uci: 'g7g6', eval: { cp: 300 } },
  },
  { eval: { cp: -120 }, bestUci: 'g1f3' },
  { eval: { cp: -120 }, bestUci: 'g7g6', pv: ['g7g6', 'h5f3'] },
  { eval: { mate: 1 }, bestUci: 'h5f7', pv: ['h5f7'] },
  { eval: { mate: 0 }, bestUci: null },
];

describe('reviewGame', () => {
  const r = reviewGame(PLIES, POSITIONS);

  it('labels every move of both players', () => {
    expect(r.moves.map((m) => `${m.moveLabel} ${m.san} ${m.label}`)).toEqual([
      '1. e4 best',
      '1... e5 best',
      '2. Qh5 inaccuracy',
      '2... Nc6 great',
      '3. Bc4 excellent',
      '3... Nf6 blunder',
      '4. Qxf7# best',
    ]);
  });

  it('counts labels per player and gives both accuracies', () => {
    expect(r.white.counts).toMatchObject({ best: 2, excellent: 1, inaccuracy: 1, blunder: 0 });
    expect(r.black.counts).toMatchObject({ best: 1, great: 1, blunder: 1 });
    expect(r.white.accuracy).toBeGreaterThan(r.black.accuracy!);
  });

  it('keeps the lines the explanation and the board need', () => {
    const nf6 = r.moves[5]!;
    expect(nf6.bestLine).toEqual(['g7g6', 'h5f3']);
    expect(nf6.replyLine).toEqual(['h5f7']);
    expect(nf6.winBefore).toBeGreaterThan(60);
    expect(nf6.winAfter).toBeLessThan(5);
    expect(r.moves[6]!.whiteWinAfter).toBe(100);
  });

  it('picks the errors as key moments, in game order', () => {
    expect(r.keyMoments).toEqual([2, 5]);
  });

  it('refuses an analysis of the wrong length', () => {
    expect(() => reviewGame(PLIES, POSITIONS.slice(1))).toThrow(/Need 8/);
  });
});

describe('aboutOpponent', () => {
  it('turns "you" into the opponent', () => {
    expect(aboutOpponent('You had a winning position and Nf6 let it slip to 2%.', 'magnus')).toBe(
      'magnus had a winning position and Nf6 let it slip to 2%.',
    );
    expect(aboutOpponent('The best answer is Qxf7, taking your pawn on f7.', 'x')).toBe(
      'The best answer is Qxf7, taking their pawn on f7.',
    );
    expect(
      aboutOpponent('In the line you end up 3 points worse off than after your move.', 'x'),
    ).toBe('In the line they end up 3 points worse off than after their move.');
  });
});

describe('isSacrifice', () => {
  // 1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6, White to move.
  const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

  it('is a piece left where it can be taken for less, or for free', () => {
    expect(isSacrifice(FEN, 'c4f7')).toBe(true);
  });

  it('is not a quiet move or a pawn move', () => {
    expect(isSacrifice(FEN, 'd1e2')).toBe(false);
    expect(isSacrifice(FEN, 'd2d4')).toBe(false);
    expect(isSacrifice(FEN, 'c4b5')).toBe(false);
  });

  it('is not a piece that nobody may take (D-645)', () => {
    // The knight on g5 guards f7, so the king can't take the bishop. Without it the king can.
    const guarded = 'rnbqkb1r/pppp1ppp/8/4p1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 0 1';
    expect(isSacrifice(guarded, 'c4f7')).toBe(false);
    expect(isSacrifice(guarded.replace('4p1N1', '4p3'), 'c4f7')).toBe(true);
    // The pawn on e6 would take on d5, but it shields its king from the rook on e1.
    const pinned = '4k3/8/4p3/8/8/2N5/8/4R1K1 w - - 0 1';
    expect(isSacrifice(pinned, 'c3d5')).toBe(false);
    expect(isSacrifice(pinned.replace('4R1K1', '6K1'), 'c3d5')).toBe(true);
  });
});

describe('great moves', () => {
  it('are not given for taking back a piece that was just taken', () => {
    // 1. e4 d5 2. exd5 Qxd5: the queen takes back on d5.
    const plies = pliesFromPgn('1. e4 d5 2. exd5 Qxd5 *');
    const pos = (bestUci: string | null): ReviewPosition => ({
      eval: { cp: 0 },
      bestUci,
    });
    const r = reviewGame(plies, [
      pos('e2e4'),
      pos('d7d5'),
      pos('e4d5'),
      { eval: { cp: 0 }, bestUci: 'd8d5', second: { uci: 'g8f6', eval: { cp: 300 } } },
      pos(null),
    ]);
    expect(r.moves[3]!.label).toBe('best');
  });
});

describe('changedVerdicts (D-372)', () => {
  const normal = reviewGame(PLIES, POSITIONS);
  const deeper = (change: Record<number, ReviewPosition>) =>
    reviewGame(
      PLIES,
      POSITIONS.map((p, i) => change[i] ?? p),
    );

  it('finds nothing when both scans agree', () => {
    expect(changedVerdicts(normal, deeper({}))).toEqual([]);
  });

  it('reports an error that is none, and a good move that is one', () => {
    // 2. Qh5 was fine after all, and 1... e5 throws something away.
    const deep = deeper({
      1: { eval: { cp: 30 }, bestUci: 'c7c5' },
      2: { eval: { cp: 350 }, bestUci: 'g1f3' },
      3: { eval: { cp: 330 }, bestUci: 'b8c6' },
    });
    expect(changedVerdicts(normal, deep)).toEqual([
      { ply: 1, was: 'best' },
      { ply: 2, was: 'inaccuracy' },
    ]);
    expect(deep.moves[1]!.label).toBe('mistake');
    expect(deep.moves[2]!.label).toBe('excellent');
  });

  it('leaves out a change between two good labels', () => {
    const deep = deeper({ 0: { eval: { cp: 30 }, bestUci: 'd2d4' } });
    expect(deep.moves[0]!.label).toBe('excellent');
    expect(changedVerdicts(normal, deep)).toEqual([]);
  });
});
