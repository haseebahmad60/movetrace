import { describe, expect, it } from 'vitest';
import { countPhaseMoves, gamePhase, nonPawnMaterial } from '../src/phase';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('nonPawnMaterial', () => {
  it('is 62 at the start (2 x (2N + 2B + 2R + Q) = 2 x 31)', () => {
    expect(nonPawnMaterial(START)).toBe(62);
  });
  it('is 0 in a king and pawn ending', () => {
    expect(nonPawnMaterial('8/5k2/4p3/8/8/4P3/5K2/8 w - - 0 50')).toBe(0);
  });
});

describe('gamePhase', () => {
  it('is opening early with full material', () => {
    expect(gamePhase(START, 0)).toBe('opening');
    expect(gamePhase(START, 23)).toBe('opening');
  });
  it('is middlegame after move 12 with lots of material', () => {
    expect(gamePhase(START, 24)).toBe('middlegame');
  });
  it('is endgame when little material is left, even early', () => {
    // Each side: rook + bishop = 8, total 16.
    expect(gamePhase('4k3/r7/8/8/8/8/R7/2B1K2b w - - 0 1', 10)).toBe('endgame');
  });
});

describe('countPhaseMoves (D-085)', () => {
  const FULL = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  const ENDGAME = '4k3/8/8/8/8/8/R7/4K3';
  const key = (board: string, ply: number) => `${board} ${ply % 2 ? 'b' : 'w'} - -`;

  it("counts only the player's own moves, by phase", () => {
    const keys = [
      ...Array.from({ length: 30 }, (_, i) => key(FULL, i)),
      ...Array.from({ length: 5 }, (_, i) => key(ENDGAME, 30 + i)),
    ];
    expect(countPhaseMoves(keys, 'white')).toEqual({ opening: 12, middlegame: 3, endgame: 3 });
    expect(countPhaseMoves(keys, 'black')).toEqual({ opening: 12, middlegame: 3, endgame: 2 });
    expect(countPhaseMoves([], 'white')).toEqual({ opening: 0, middlegame: 0, endgame: 0 });
  });
});
