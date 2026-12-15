import { describe, expect, it } from 'vitest';
import { positionKey } from '../src/position-key';

describe('positionKey', () => {
  it('drops the halfmove clock and fullmove number', () => {
    expect(positionKey('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1')).toBe(
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3',
    );
  });

  it('gives the same key for the same position reached on different moves', () => {
    const early = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    const late = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 6 5';
    expect(positionKey(early)).toBe(positionKey(late));
  });

  it('keeps side to move, so the same board with the other side to move is different', () => {
    const white = '8/8/8/4k3/8/8/4K3/8 w - - 0 40';
    const black = '8/8/8/4k3/8/8/4K3/8 b - - 0 40';
    expect(positionKey(white)).not.toBe(positionKey(black));
  });

  it('keeps castling rights, since they change which moves are legal', () => {
    const canCastle = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    const cannot = 'r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1';
    expect(positionKey(canCastle)).not.toBe(positionKey(cannot));
  });

  it('accepts a FEN that already has no move counters', () => {
    expect(positionKey('8/8/8/4k3/8/8/4K3/8 w - -')).toBe('8/8/8/4k3/8/8/4K3/8 w - -');
  });

  it('ignores extra whitespace', () => {
    expect(positionKey('  8/8/8/4k3/8/8/4K3/8   w - -  0 1 ')).toBe('8/8/8/4k3/8/8/4K3/8 w - -');
  });

  it('throws on something that is not a FEN', () => {
    expect(() => positionKey('hello')).toThrow(/Not a valid FEN/);
  });
});
