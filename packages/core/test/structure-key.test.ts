import { describe, expect, it } from 'vitest';
import { structureKey } from '../src/structure-key';

describe('structureKey', () => {
  it('keeps only pawns', () => {
    expect(structureKey('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe(
      '8/pppppppp/8/8/8/8/PPPPPPPP/8',
    );
  });

  it('matches the same pawns with different pieces and side to move', () => {
    const a = 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N2N2/PP3PPP/R2QKB1R w KQ - 0 9';
    const b = '2r2rk1/pp3ppp/4p3/3p4/2PP4/8/PP3PPP/2R2RK1 b - - 0 25';
    expect(structureKey(a)).toBe(structureKey(b));
  });

  it('differs when one pawn moves', () => {
    const a = '4k3/pppp4/8/8/8/8/PPPP4/4K3 w - - 0 1';
    const b = '4k3/ppp5/3p4/8/8/8/PPPP4/4K3 w - - 0 1';
    expect(structureKey(a)).not.toBe(structureKey(b));
  });

  it('throws on a broken FEN', () => {
    expect(() => structureKey('8/8 w')).toThrow();
  });
});
