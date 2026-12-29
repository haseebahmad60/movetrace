import { describe, expect, it } from 'vitest';
import { countGoodMoves, isClearPuzzle } from '../src/good-moves';
import { puzzleThemes } from '../src/puzzle-themes';
import { onePerPosition } from '../src/scheduler';

describe('one clear answer (D-550)', () => {
  it('counts the moves that would be accepted as an answer', () => {
    // 100 centipawns around equal are about 9 points of win chance, 300 are 25.
    expect(countGoodMoves('white', [{ cp: 0 }, { cp: -300 }])).toBe(1);
    expect(countGoodMoves('white', [{ cp: 0 }, { cp: -50 }, { cp: -100 }, { cp: -300 }])).toBe(3);
    // Scores are White's, so for Black the best move has the lowest one.
    expect(countGoodMoves('black', [{ cp: 0 }, { cp: 300 }])).toBe(1);
    expect(countGoodMoves('black', [{ mate: -2 }, { cp: -200 }])).toBe(1);
  });

  it('a mistake with four good moves is no puzzle, one not checked yet is', () => {
    expect([undefined, 1, 3, 4].map((goodMoves) => isClearPuzzle({ goodMoves }))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('leaves such mistakes out of the puzzles, but not what is learned already', () => {
    const m = (id: string, goodMoves?: number) => ({ id, positionKey: id, drop: 30, goodMoves });
    const all = [m('a', 1), m('b', 4), m('c', 4), m('d')];
    const reviews = new Map([['c', { retired: true, dueAt: 0 }]]);
    expect(onePerPosition(all, reviews).map((x) => x.id)).toEqual(['a', 'c', 'd']);
    expect(onePerPosition(all, reviews, true)).toHaveLength(4);
  });

  it('says so in the themes, and calls a worse position a defense', () => {
    const themes = (winBefore: number, goodMoves?: number) =>
      puzzleThemes({
        fenBefore: '4k3/8/8/8/8/8/R7/1R2K3 w - - 0 1',
        bestUci: 'a2a7',
        winBefore,
        phase: 'endgame',
        motifs: [],
        ...(goodMoves && { goodMoves }),
      });
    expect(themes(50, 1)).toEqual(expect.arrayContaining(['equality', 'onlyMove']));
    expect(themes(50, 2)).not.toContain('onlyMove');
    expect(themes(30)).toContain('defense');
    expect(themes(30)).not.toContain('equality');
  });
});
