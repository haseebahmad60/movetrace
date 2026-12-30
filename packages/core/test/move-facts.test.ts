import { describe, expect, it } from 'vitest';
import { factsText, moveFacts } from '../src/move-facts';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('moveFacts', () => {
  it('names development, the center and castling', () => {
    expect(moveFacts(START, 'e2e4')).toEqual(['takes space in the center']);
    expect(moveFacts(START, 'g1f3')).toEqual(['develops the knight']);
    const castle = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
    expect(moveFacts(castle, 'e1g1')).toContain('moves the king away from the center');
  });

  it('tells taking back from taking a free or a bigger piece', () => {
    const fen = '4k3/5p2/4B3/8/8/8/8/4K3 b - - 0 1';
    const prev = { previousUci: 'c4e6', previousCaptured: 'b' };
    expect(moveFacts(fen, 'f7e6', prev)[0]).toBe('takes back on e6');
    expect(moveFacts(fen, 'f7e6')[0]).toBe('takes the undefended bishop on e6');
    // The bishop took only a pawn: winning it is not "taking back".
    expect(moveFacts(fen, 'f7e6', { ...prev, previousCaptured: 'p' })[0]).toMatch(/takes the/);
  });

  it('names a new attack only when the attacker is safe', () => {
    // A knight to c7 forks king and rook; to e5 it could be taken by a pawn.
    expect(moveFacts('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'b5c7')).toEqual([
      'gives check',
      'attacks the rook on a8',
    ]);
    const guarded = '4k3/8/3p4/8/2r5/5N2/8/4K3 w - - 0 1';
    expect(moveFacts(guarded, 'f3e5')).toEqual([]);
    expect(moveFacts(guarded, 'f3d2')).toEqual(['attacks the rook on c4']);
  });

  it('says who protects what, only when the moved piece does it', () => {
    const fen = '4k3/8/8/8/1b6/8/3N4/2K5 b - - 0 1';
    expect(moveFacts('4k3/8/8/8/1b6/8/3N4/K7 w - - 0 1', 'a1b2').join()).not.toMatch(/protects/);
    expect(moveFacts('4k3/8/8/8/1b6/8/3N4/1K6 w - - 0 1', 'b1c2')).toContain(
      'protects the knight on d2',
    );
    expect(moveFacts(fen, 'b4d2')[0]).toBe('takes the knight on d2');
  });

  it('ends at checkmate and stalemate, and ignores an illegal move', () => {
    expect(moveFacts('4r1k1/5ppp/8/8/3R4/8/5PPP/6K1 b - - 0 1', 'e8e1')).toEqual(['is checkmate']);
    expect(moveFacts('7k/8/5K2/6Q1/8/8/8/8 w - - 0 1', 'g5g6')).toEqual(['is stalemate']);
    expect(moveFacts(START, 'e2e5')).toEqual([]);
  });

  it('names no attack by a pinned piece, or in the middle of a trade (D-180)', () => {
    // On e4 the knight is pinned to its king by the rook, so it can't take the queen.
    expect(moveFacts('4r2k/8/3q4/8/8/3P4/5N2/4K3 w - - 0 1', 'f2e4').join()).not.toMatch(/attacks/);
    expect(moveFacts('7k/8/3q4/8/8/3P4/5N2/4K3 w - - 0 1', 'f2e4')).toContain(
      'attacks the queen on d6',
    );
    // Bxf6 looks at the rook on h8, but the queen takes the bishop back.
    const trade = '3qk2r/8/5n2/6B1/8/8/5R2/4K3 w - - 0 1';
    expect(moveFacts(trade, 'g5f6')).toEqual(['takes the knight on f6']);
  });

  it('names a checkmate that the move threatens or stops (D-627)', () => {
    const scholar = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3';
    expect(moveFacts(scholar, 'd1h5')).toEqual(['threatens checkmate with Qxf7']);
    const attacked = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
    expect(moveFacts(attacked, 'g7g6')).toEqual([
      'stops the threat of checkmate with Qxf7',
      'attacks the queen on h5',
    ]);
    // The knight looks good on f6 and lets the checkmate happen.
    expect(moveFacts(attacked, 'g8f6').join()).not.toMatch(/checkmate/);
  });

  it('is not impressed by a checkmate that was there before, or by a check in between', () => {
    expect(moveFacts('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'h2h3')).toEqual([]);
    const later = '6k1/5ppp/8/8/8/8/3n1PPP/R5K1 b - - 0 1';
    expect(moveFacts(later, 'd2f3')).toEqual(['gives check']);
    expect(moveFacts(later, 'h7h6')).toEqual(['stops the threat of checkmate with Ra8']);
  });

  it('joins facts into one phrase', () => {
    expect(factsText(['gives check', 'attacks the rook on a8'])).toBe(
      'gives check and attacks the rook on a8',
    );
  });
});
