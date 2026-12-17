import { describe, expect, it } from 'vitest';
import { detectMotifs, isFork, isHangingPiece, isMissedMate, type MotifInput } from '../src/motifs';

function input(partial: Partial<MotifInput>): MotifInput {
  return {
    fenBefore: '4k3/8/8/8/8/8/8/4K3 w - - 0 1',
    playedUci: 'e1e2',
    mover: 'white',
    evalBefore: { cp: 0 },
    evalAfter: { cp: 0 },
    refutationUci: null,
    ...partial,
  };
}

describe('hanging piece', () => {
  it('undefended knight gets taken', () => {
    const m = detectMotifs(
      input({
        fenBefore: '3qk3/8/8/8/8/5N2/8/6K1 w - - 0 1',
        playedUci: 'f3d4',
        refutationUci: 'd8d4',
      }),
    );
    expect(m).toContain('hanging_piece');
  });

  it('defended queen taken by a knight counts when the line keeps the material', () => {
    // After 1. Qd4, the knight on b5 takes it. The c3 pawn takes back, but 9 for 3 is a win.
    const fen = '4k3/8/8/1n6/3Q4/2P5/8/4K3 b - - 0 1';
    expect(isHangingPiece(fen, 'b5d4', 'white', ['b5d4', 'c3d4'])).toBe(true);
    // Without the line there is no proof, so no label (D-065).
    expect(isHangingPiece(fen, 'b5d4', 'white')).toBe(false);
  });

  it('a defended knight traded for a knight is not hanging', () => {
    expect(isHangingPiece('4k3/8/8/1n6/3N4/2P5/8/4K3 b - - 0 1', 'b5d4', 'white')).toBe(false);
  });

  it('losing a pawn is not a hanging piece', () => {
    expect(isHangingPiece('4k3/8/8/1n6/3P4/8/8/4K3 b - - 0 1', 'b5d4', 'white')).toBe(false);
  });
});

describe('fork', () => {
  const afterMistake = '4k3/8/8/8/3n4/8/8/R3K1R1 b - - 1 1';

  it('knight on c2 attacks the king and the a1 rook', () => {
    expect(isFork(afterMistake, 'd4c2', 'white')).toBe(true);
  });

  it('a knight attacking only one valuable piece is not a fork', () => {
    expect(isFork(afterMistake, 'd4b3', 'white')).toBe(false);
  });
});

describe('missed mate', () => {
  it('white had mate and lost it', () => {
    expect(isMissedMate(input({ evalBefore: { mate: 2 }, evalAfter: { cp: 300 } }))).toBe(true);
  });

  it('a slower mate is not a missed mate', () => {
    expect(isMissedMate(input({ evalBefore: { mate: 2 }, evalAfter: { mate: 4 } }))).toBe(false);
  });

  it('works for black (mate is negative from White’s view)', () => {
    expect(
      isMissedMate(input({ mover: 'black', evalBefore: { mate: -2 }, evalAfter: { cp: -100 } })),
    ).toBe(true);
  });
});

describe('back rank', () => {
  it('rook leaves the first rank and Re1 mates', () => {
    const m = detectMotifs(
      input({
        fenBefore: '4r1k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
        playedUci: 'd1d4',
        evalBefore: { cp: 0 },
        evalAfter: { mate: -1 },
        refutationUci: 'e8e1',
        refutationLine: ['e8e1'],
      }),
    );
    expect(m).toContain('back_rank');
  });

  it('no back rank tag without a quick mate', () => {
    const m = detectMotifs(
      input({
        fenBefore: '4r1k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
        playedUci: 'd1d4',
        evalAfter: { cp: -500 },
        refutationUci: 'e8e1',
      }),
    );
    expect(m).not.toContain('back_rank');
  });
});
