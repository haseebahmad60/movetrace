import { describe, expect, it } from 'vitest';
import { play } from '../src/puzzles';
import { isPromotion, promotionUci } from '../src/promotion';

// White pawn on e7, about to promote; black king far away.
const FEN = '8/4P3/8/8/8/8/k7/4K3 w - - 0 1';

describe('promotion', () => {
  it('is a pawn reaching the last rank, and nothing else', () => {
    expect(isPromotion(FEN, 'e7', 'e8')).toBe(true);
    expect(isPromotion(FEN, 'e1', 'e2')).toBe(false);
    expect(isPromotion('8/8/8/8/8/8/4p3/K6k b - - 0 1', 'e2', 'e1')).toBe(true);
  });

  it('keeps the piece the player chose, including underpromotion', () => {
    for (const piece of ['q', 'n', 'r', 'b'] as const) {
      const uci = promotionUci('e7', 'e8', piece);
      expect(uci).toBe(`e7e8${piece}`);
      expect(play(FEN, uci).get('e8')).toEqual({ type: piece, color: 'w' });
    }
  });
});
