import { describe, expect, it } from 'vitest';
import { exchangeText, lineBalance, pieceList } from '../src/balance';

describe('lineBalance', () => {
  // White bishop g5 can take the f6 knight; the g7 pawn takes back.
  const TRADE = '4k3/6p1/5n2/6B1/8/8/8/4K3 w - - 0 1';

  it('names what is left after equal trades cancel', () => {
    const b = lineBalance(TRADE, ['g5f6', 'g7f6', 'e1e2'], 'white');
    expect(b).toMatchObject({ lost: ['b'], won: ['n'], net: 0, mated: null });
    expect(lineBalance(TRADE, ['g5f6', 'g7f6', 'e1e2'], 'black').net).toBe(0);
  });

  it('stops before a capture that can still be answered', () => {
    // The line is cut right after Bxf6, while gxf6 is possible: nothing can be said yet.
    expect(lineBalance(TRADE, ['g5f6'], 'white')).toMatchObject({ lost: [], won: [], net: 0 });
    // Without the g7 pawn nothing takes back, so the knight is won.
    const free = '4k3/8/5n2/6B1/8/8/8/4K3 w - - 0 1';
    expect(lineBalance(free, ['g5f6'], 'white')).toMatchObject({ won: ['n'], net: 3 });
  });

  it('starts from the piece just lost, so taking back is even', () => {
    const fen = '4k3/5p2/4B3/8/8/8/8/4K3 b - - 0 1';
    expect(lineBalance(fen, ['f7e6', 'e1e2'], 'black').net).toBe(3);
    expect(lineBalance(fen, ['f7e6', 'e1e2'], 'black', { lost: ['b'], won: [] })).toMatchObject({
      won: [],
      net: 0,
    });
    // A rook trade that just ended is not a lost rook (D-160).
    const traded = { lost: ['r'], won: ['r'] };
    expect(lineBalance(fen, ['e8e7'], 'black', traded)).toMatchObject({ lost: [], net: 0 });
  });

  it('counts promotions and sees mate', () => {
    expect(lineBalance('8/P6k/8/8/8/8/8/K7 w - - 0 1', ['a7a8q'], 'white').net).toBe(8);
    const mate = lineBalance('4r1k1/5ppp/8/8/3R4/8/5PPP/6K1 b - - 0 1', ['e8e1'], 'white');
    expect(mate.mated).toBe('white');
  });
});

describe('pieceList and exchangeText', () => {
  it('reads like a sentence, biggest piece first', () => {
    expect(pieceList(['p', 'r', 'p'])).toBe('a rook and two pawns');
    expect(pieceList(['p', 'b', 'q'])).toBe('a queen, a bishop and a pawn');
    expect(exchangeText(['r'], ['b'])).toBe('a rook for a bishop');
    expect(exchangeText(['n'], [])).toBe('a knight');
  });
});
