import { describe, expect, it } from 'vitest';
import { pliesFromPgn } from '../src/game';
import type { PositionAnalysis } from '../src/mistakes';
import { aboutOpponent, reviewGame } from '../src/review';

// 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6?? 4. Qxf7#
const PLIES = pliesFromPgn('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0');
const POSITIONS: PositionAnalysis[] = [
  { eval: { cp: 30 }, bestUci: 'e2e4' },
  { eval: { cp: 30 }, bestUci: 'e7e5' },
  { eval: { cp: 30 }, bestUci: 'g1f3' },
  { eval: { cp: -120 }, bestUci: 'b8c6', pv: ['b8c6', 'g1f3'] },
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
      '2... Nc6 best',
      '3. Bc4 good',
      '3... Nf6 blunder',
      '4. Qxf7# best',
    ]);
  });

  it('counts labels per player and gives both accuracies', () => {
    expect(r.white.counts).toMatchObject({ best: 2, good: 1, inaccuracy: 1, blunder: 0 });
    expect(r.black.counts).toMatchObject({ best: 2, blunder: 1 });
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
