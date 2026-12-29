import { describe, expect, it } from 'vitest';
import { play } from '../src/puzzles/puzzles';
import { isPromotion, parseTypedMove, promotionUci } from '../src/board/promotion';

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

describe('typed moves', () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  it('reads chess notation, lower case and squares', () => {
    expect(parseTypedMove(START, 'e4')).toBe('e2e4');
    expect(parseTypedMove(START, 'Nf3')).toBe('g1f3');
    expect(parseTypedMove(START, 'nf3')).toBe('g1f3');
    expect(parseTypedMove(START, ' g1f3 ')).toBe('g1f3');
    expect(parseTypedMove(START, 'g1-f3')).toBe('g1f3');
    expect(parseTypedMove(START, 'Nf3+')).toBe('g1f3');
  });

  it('refuses illegal or unreadable moves', () => {
    expect(parseTypedMove(START, 'e5')).toBeNull();
    expect(parseTypedMove(START, 'Ke2')).toBeNull();
    expect(parseTypedMove(START, 'hello')).toBeNull();
    expect(parseTypedMove(START, '')).toBeNull();
  });

  it('castles and promotes', () => {
    const castle = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    expect(parseTypedMove(castle, 'O-O')).toBe('e1g1');
    expect(parseTypedMove(castle, '0-0-0')).toBe('e1c1');
    expect(parseTypedMove(FEN, 'e8=N')).toBe('e7e8n');
    expect(parseTypedMove(FEN, 'e8')).toBe('e7e8q');
    expect(parseTypedMove(FEN, 'e7e8')).toBe('e7e8q');
  });

  it('tells a b-pawn move from a bishop move', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/8/1P6/P1PPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(parseTypedMove(fen, 'b4')).toBe('b3b4');
    expect(parseTypedMove(fen, 'bb2')).toBe('c1b2');
  });
});
