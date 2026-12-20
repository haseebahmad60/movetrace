import { describe, expect, it } from 'vitest';
import {
  isDeflection,
  isDiscoveredAttack,
  isPin,
  isRemovingTheDefender,
  isSkewer,
  lineMotifs,
  lineOutcome,
} from '../src/tactics';
import { detectMotifs, retagMotifs } from '../src/motifs';

// Each position has White to move; White is the side playing the tactic.

describe('lineOutcome', () => {
  it('counts material won and captures', () => {
    // 1. Rxe8+ (queen) and nothing back.
    const o = lineOutcome('4q1k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1', ['e1e8']);
    expect(o).toMatchObject({ played: 1, swing: 9, mate: true });
    expect(o.captures).toEqual([{ ply: 0, square: 'e8', piece: 'q' }]);
  });

  it('stops at an illegal move', () => {
    expect(lineOutcome('4k3/8/8/8/8/8/8/4K3 w - - 0 1', ['e1e2', 'a1a2']).played).toBe(1);
  });
});

describe('pin', () => {
  const fen = '4k3/7p/8/4n3/8/8/5P2/R5K1 w - - 0 1';

  it('Re1 pins the knight to the king, f4 and fxe5 win it', () => {
    expect(isPin(fen, ['a1e1', 'h7h6', 'f2f4', 'h6h5', 'f4e5'])).toBe(true);
  });

  it('the same pin without winning anything is not labeled', () => {
    expect(isPin(fen, ['a1e1', 'h7h6'])).toBe(false);
  });
});

describe('skewer', () => {
  const fen = 'r7/7p/2k5/8/8/3B4/8/6K1 w - - 0 1';

  it('Be4+ skewers the king to the a8 rook', () => {
    expect(isSkewer(fen, ['d3e4', 'c6d6', 'e4a8'])).toBe(true);
    expect(isPin(fen, ['d3e4', 'c6d6', 'e4a8'])).toBe(false);
  });

  it('no skewer when the rook is never taken', () => {
    expect(isSkewer(fen, ['d3e4', 'c6d6', 'g1g2'])).toBe(false);
  });
});

describe('discovered attack', () => {
  const fen = '4q1k1/7p/8/8/4N3/8/8/4R1K1 w - - 0 1';

  it('Nf6+ uncovers the e1 rook on the e8 queen', () => {
    expect(isDiscoveredAttack(fen, ['e4f6', 'g8g7', 'e1e8'])).toBe(true);
  });

  it('a knight move that uncovers nothing is not a discovered attack', () => {
    expect(isDiscoveredAttack('4q1k1/7p/8/8/8/3N4/8/4R1K1 w - - 0 1', ['d3f4', 'h7h6'])).toBe(
      false,
    );
  });
});

describe('removing the defender', () => {
  const fen = '6k1/6pp/5n2/3b2B1/8/8/8/3R2K1 w - - 0 1';

  it('Bxf6 removes the only defender of d5, then Rxd5', () => {
    expect(isRemovingTheDefender(fen, ['g5f6', 'g7f6', 'd1d5'])).toBe(true);
    expect(isDeflection(fen, ['g5f6', 'g7f6', 'd1d5'])).toBe(false);
  });

  it('not when d5 has a second defender', () => {
    // A pawn on c6 also guards d5.
    const guarded = '6k1/6pp/2p2n2/3b2B1/8/8/8/3R2K1 w - - 0 1';
    expect(isRemovingTheDefender(guarded, ['g5f6', 'g7f6', 'd1d5'])).toBe(false);
  });
});

describe('deflection', () => {
  const fen = '3r2k1/3q1ppp/8/8/8/8/5PPP/3QR1K1 w - - 0 1';

  it('Re8+ drags the d8 rook away from the queen, then Qxd7', () => {
    expect(isDeflection(fen, ['e1e8', 'd8e8', 'd1d7'])).toBe(true);
    expect(lineMotifs(fen, ['e1e8', 'd8e8', 'd1d7'])).toContain('deflection');
  });

  it('a quiet first move is not a deflection', () => {
    expect(isDeflection(fen, ['h2h3', 'h7h6', 'd1d7'])).toBe(false);
  });
});

describe('detectMotifs with lines', () => {
  it('labels the tactic that punished the mistake', () => {
    // Black played ...Kd7?? (from e8... here: the knight was free before); simpler: the
    // position after Black's mistake is the pin position with White to move.
    const m = detectMotifs({
      fenBefore: '3k4/7p/8/4n3/8/8/5P2/R5K1 b - - 0 1',
      playedUci: 'd8e8',
      mover: 'black',
      evalBefore: { cp: 0 },
      evalAfter: { cp: 300 },
      refutationUci: 'a1e1',
      refutationLine: ['a1e1', 'h7h6', 'f2f4', 'h6h5', 'f4e5'],
    });
    expect(m).toContain('pin');
  });

  it('labels the tactic a missed win would have played', () => {
    const m = detectMotifs({
      fenBefore: 'r7/7p/2k5/8/8/3B4/8/6K1 w - - 0 1',
      playedUci: 'g1g2',
      mover: 'white',
      evalBefore: { cp: 500 },
      evalAfter: { cp: 0 },
      refutationUci: null,
      bestLine: ['d3e4', 'c6d6', 'e4a8'],
      missedWin: true,
    });
    expect(m).toEqual(['skewer']);
  });

  it('ignores a refutation line that does not start with the refutation move', () => {
    const m = detectMotifs({
      fenBefore: '3k4/7p/8/4n3/8/8/5P2/R5K1 b - - 0 1',
      playedUci: 'd8e8',
      mover: 'black',
      evalBefore: { cp: 0 },
      evalAfter: { cp: 300 },
      refutationUci: 'g1g2',
      refutationLine: ['a1e1', 'h7h6', 'f2f4', 'h6h5', 'f4e5'],
    });
    expect(m).not.toContain('pin');
  });
});

describe('quiet first move (D-079)', () => {
  // Na3-b5 threatens nothing yet; after ...h6, Nc7+ forks the king and the a8 rook.
  const fen = 'r3k3/7p/8/8/8/N7/8/6K1 w - - 0 1';

  it('names a fork that the line plays on its second move', () => {
    expect(lineMotifs(fen, ['a3b5', 'h7h6', 'b5c7', 'e8d7', 'c7a8'])).toEqual(['fork']);
  });

  it('not when the forked piece is never taken', () => {
    expect(lineMotifs(fen, ['a3b5', 'h7h6', 'b5c7', 'e8d7', 'g1g2'])).toEqual([]);
  });

  it('still finds a fork on the first move', () => {
    const now = 'r3k3/7p/8/1N6/8/8/8/6K1 w - - 0 1';
    expect(lineMotifs(now, ['b5c7', 'e8d7', 'c7a8'])).toEqual(['fork']);
  });
});

describe('retagMotifs (D-079)', () => {
  it('adds the tactic the better move had, and keeps the old labels', () => {
    expect(
      retagMotifs({
        motifs: ['missed_mate'],
        fenBefore: 'r3k3/7p/8/8/8/N7/8/6K1 w - - 0 1',
        playedUci: 'g1g2',
        bestLine: ['a3b5', 'h7h6', 'b5c7', 'e8d7', 'c7a8'],
      }),
    ).toEqual(['fork', 'missed_mate']);
  });

  it('adds nothing when a line proves nothing', () => {
    expect(
      retagMotifs({
        motifs: [],
        fenBefore: 'r3k3/7p/8/8/8/N7/8/6K1 w - - 0 1',
        playedUci: 'g1g2',
        bestLine: ['a3b5', 'h7h6'],
      }),
    ).toEqual([]);
  });
});
