import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  detectMotifs,
  fairMotifs,
  isFork,
  isFreePiece,
  isHangingPiece,
  renewMotifs,
} from '../src/motifs';
import { renewMistakeMotifs } from '../src/mistakes';
import {
  isDeflection,
  isDiscoveredAttack,
  isPin,
  isRemovingTheDefender,
  isSkewer,
} from '../src/tactics';

/*
 * A curated set of positions for each tactic (decision D-065): one where the tactic
 * works, and at least one where the shape is on the board but the tactic does not work.
 * Fewer, correct labels beat many misleading ones, so every negative case must stay
 * unlabeled. Each line is checked for legality first, so a typo can't make a test pass.
 */

function legal(fen: string, line: string[]) {
  const chess = new Chess(fen);
  for (const uci of line)
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return line;
}

describe('pin', () => {
  const fen = '4k3/8/8/4n3/5P2/8/8/R5K1 w - - 0 1';

  it('works: Re1 pins the knight, fxe5 wins it', () => {
    expect(isPin(fen, legal(fen, ['a1e1', 'e8d7', 'f4e5']))).toBe(true);
  });

  it('shape only: the pinned knight gets defended and nothing is won', () => {
    const held = '4k3/3p4/8/4n3/8/8/8/R5K1 w - - 0 1';
    expect(isPin(held, legal(held, ['a1e1', 'd7d6', 'g1f2']))).toBe(false);
  });

  it('shape only: material is won, but not the pinned piece', () => {
    // Re1 pins the knight; the line then wins the a7 rook instead.
    const other = '4k3/r7/8/4n3/8/8/8/R5K1 w - - 0 1';
    expect(isPin(other, legal(other, ['a1e1', 'e8d8', 'e1a1', 'e5c6', 'a1a7']))).toBe(false);
  });
});

describe('skewer', () => {
  const fen = '8/8/8/2k4r/8/8/8/R5K1 w - - 0 1';

  it('works: Ra5+ and the h5 rook falls', () => {
    expect(isSkewer(fen, legal(fen, ['a1a5', 'c5b4', 'a5h5']))).toBe(true);
  });

  it('shape only: the rook behind is defended, the trade wins nothing', () => {
    const held = '8/8/6p1/2k4r/8/8/8/R5K1 w - - 0 1';
    expect(isSkewer(held, legal(held, ['a1a5', 'c5b4', 'a5h5', 'g6h5']))).toBe(false);
  });
});

describe('discovered attack', () => {
  const fen = '4k3/6r1/8/8/3N4/8/1B6/7K w - - 0 1';

  it('works: the knight moves, the b2 bishop takes the g7 rook', () => {
    expect(isDiscoveredAttack(fen, legal(fen, ['d4b5', 'e8d8', 'b2g7']))).toBe(true);
  });

  it('shape only: the gain is the knight taking a queen, not the uncovered attack', () => {
    // Nxb5 uncovers the bishop on g7, but the rook simply steps away. Before D-065 this
    // was labeled because the line won material somewhere.
    const elsewhere = '4k3/6r1/8/1q6/3N4/8/1B6/7K w - - 0 1';
    expect(isDiscoveredAttack(elsewhere, legal(elsewhere, ['d4b5', 'g7g8', 'h1h2']))).toBe(false);
  });

  it('works: a discovered check that wins material', () => {
    const check = '4q1k1/7p/8/8/4N3/8/8/4R1K1 w - - 0 1';
    expect(isDiscoveredAttack(check, legal(check, ['e4f6', 'g8g7', 'e1e8']))).toBe(true);
  });
});

describe('removing the defender', () => {
  const fen = '6k1/6p1/5n2/3b4/8/2B5/8/3R2K1 w - - 0 1';

  it('works: Bxf6 gxf6 Rxd5', () => {
    expect(isRemovingTheDefender(fen, legal(fen, ['c3f6', 'g7f6', 'd1d5']))).toBe(true);
  });

  it('shape only: d5 has a second defender, and the line loses material', () => {
    const held = '6k1/6p1/4pn2/3b4/8/2B5/8/3R2K1 w - - 0 1';
    expect(isRemovingTheDefender(held, legal(held, ['c3f6', 'g7f6', 'd1d5', 'e6d5']))).toBe(false);
  });
});

describe('deflection', () => {
  const fen = '3r2k1/3q1ppp/8/8/8/8/5PPP/3QR1K1 w - - 0 1';

  it('works: Re8+ Rxe8 Qxd7', () => {
    expect(isDeflection(fen, legal(fen, ['e1e8', 'd8e8', 'd1d7']))).toBe(true);
  });

  it('shape only: the check is answered by a king move, the guard stays', () => {
    const luft = '3r2k1/3q1pp1/7p/8/8/8/5PPP/3QR1K1 w - - 0 1';
    expect(isDeflection(luft, legal(luft, ['e1e8', 'g8h7', 'd1d7']))).toBe(false);
  });
});

describe('fork', () => {
  const after = '4k3/8/8/8/3n4/8/8/R3K1R1 b - - 1 1';

  it('works: Nc2+ and the a1 rook falls', () => {
    expect(isFork(after, 'd4c2', 'white', legal(after, ['d4c2', 'e1e2', 'c2a1']))).toBe(true);
  });

  it('shape only: the forking knight is simply taken', () => {
    const covered = '4k3/8/8/8/2Qn4/8/8/R3K1R1 b - - 1 1';
    expect(isFork(covered, 'd4c2', 'white', legal(covered, ['d4c2', 'c4c2']))).toBe(false);
  });
});

describe('hanging piece', () => {
  it('works: an undefended knight is taken and kept', () => {
    const fen = '3qk3/8/8/8/3N4/8/8/6K1 b - - 0 1';
    expect(isHangingPiece(fen, 'd8d4', 'white', legal(fen, ['d8d4', 'g1h1']))).toBe(true);
  });

  it('shape only: the "free" knight is poisoned, taking it loses the queen', () => {
    const fen = '3k4/q7/8/8/3N4/8/7K/R7 b - - 0 1';
    const line = legal(fen, ['a7d4', 'a1d1', 'd8e7', 'd1d4']);
    expect(isHangingPiece(fen, 'a7d4', 'white', line)).toBe(false);
  });

  it('shape only: a defended knight taken by a queen is a trade, not a hanging piece', () => {
    const fen = '3qk3/8/8/8/3N4/2P5/8/6K1 b - - 0 1';
    expect(isHangingPiece(fen, 'd8d4', 'white', legal(fen, ['d8d4', 'c3d4']))).toBe(false);
  });
});

describe('hanging piece after a capture (D-500)', () => {
  // From a real game: Rxc2 bxc2 trades the rooks and lets the pawn through.
  const trade = {
    fenBefore: '8/2r2pk1/6p1/8/8/1p3P2/2r3RP/1R4K1 w - - 4 51',
    playedUci: 'g2c2',
    refutationLine: ['b3c2', 'b1c1', 'g7f6', 'g1f2', 'f6e5', 'f2e2', 'c7c3', 'h2h3'],
  };
  const base = { mover: 'white' as const, evalBefore: { cp: 0 }, evalAfter: { cp: -500 } };

  it('a trade is not a hanging piece', () => {
    const m = { ...trade, ...base, refutationUci: 'b3c2' };
    expect(detectMotifs(m)).not.toContain('hanging_piece');
    expect(detectMotifs({ ...m, refutationLine: undefined })).not.toContain('hanging_piece');
  });

  it('a queen that took a rook and is taken is one', () => {
    const m = {
      fenBefore: '3rk3/8/8/8/8/8/3Q4/6K1 w - - 0 1',
      playedUci: 'd2d8',
      refutationLine: ['e8d8', 'g1g2'],
    };
    expect(detectMotifs({ ...m, ...base, refutationUci: 'e8d8' })).toContain('hanging_piece');
    expect(fairMotifs({ ...m, motifs: ['hanging_piece'] })).toEqual(['hanging_piece']);
  });

  it('fairMotifs takes only that label off a stored mistake', () => {
    expect(fairMotifs({ ...trade, motifs: ['hanging_piece', 'pin'] })).toEqual(['pin']);
    const unknown = { ...trade, refutationLine: undefined, motifs: ['hanging_piece' as const] };
    expect(fairMotifs(unknown)).toEqual(['hanging_piece']);
  });
});

describe('back rank', () => {
  const before = '4r1k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
  const base = {
    fenBefore: before,
    playedUci: 'd1d4',
    mover: 'white' as const,
    evalBefore: { cp: 0 },
    evalAfter: { mate: -1 },
    refutationUci: 'e8e1',
  };

  it('works: Re1# with the king shut in by its own pawns', () => {
    expect(detectMotifs({ ...base, refutationLine: ['e8e1'] })).toContain('back_rank');
  });

  it('shape only: the king has an escape square, so Re1+ is not mate', () => {
    const luft = '4r1k1/5ppp/8/8/8/7P/5PP1/3R2K1 w - - 0 1';
    const m = detectMotifs({ ...base, fenBefore: luft, refutationLine: ['e8e1', 'g1h2'] });
    expect(m).not.toContain('back_rank');
  });

  it('no line, no label: the eval alone is not proof', () => {
    expect(detectMotifs(base)).not.toContain('back_rank');
  });

  it('a mate that is not on the back rank is not a back-rank mate', () => {
    // Black mates with the queen on g2, not with a piece on the first rank.
    const fen = '6k1/8/8/8/8/5q1P/6P1/4R1K1 b - - 0 1';
    const m = detectMotifs({
      fenBefore: '6k1/8/8/8/8/5q1P/6P1/R5K1 w - - 0 1',
      playedUci: 'a1e1',
      mover: 'white',
      evalBefore: { cp: 0 },
      evalAfter: { mate: -1 },
      refutationUci: 'f3g2',
      refutationLine: legal(fen, ['f3g2']),
    });
    expect(m).not.toContain('back_rank');
  });
});

describe('missed free piece (D-502)', () => {
  // The knight on d5 has no defender, and White moved the king.
  const free = {
    fenBefore: '6k1/5ppp/8/3n4/8/8/5PPP/3R2K1 w - - 0 1',
    playedUci: 'g1f1',
    bestLine: ['d1d5', 'g7g6', 'd5d8', 'g8g7'],
  };

  it('works: the best move takes a knight and keeps it', () => {
    expect(isFreePiece(free)).toBe(true);
    const m = detectMotifs({
      ...free,
      mover: 'white',
      evalBefore: { cp: 500 },
      evalAfter: { cp: 100 },
      refutationUci: null,
    });
    expect(m).toEqual(['free_piece']);
  });

  it('no line, no label', () => {
    expect(isFreePiece({ ...free, bestLine: undefined })).toBe(false);
    expect(isFreePiece({ ...free, bestLine: ['d1d5'] })).toBe(true);
  });

  it('a piece that is taken back was not free', () => {
    const defended = '3r2k1/5ppp/8/3n4/8/8/5PPP/3R2K1 w - - 0 1';
    const line = ['d1d5', 'd8d5', 'g1f1'];
    expect(isFreePiece({ ...free, fenBefore: defended, bestLine: line })).toBe(false);
  });

  it('a pawn is not a piece', () => {
    const pawn = '6k1/5ppp/8/3p4/8/8/5PPP/3R2K1 w - - 0 1';
    expect(isFreePiece({ ...free, fenBefore: pawn })).toBe(false);
  });

  it('taking back what the opponent just took is not a free piece', () => {
    // Black's knight has just taken a knight on d5.
    const previous = { fen: '6k1/5ppp/5n2/3N4/8/8/5PPP/3R2K1 b - - 0 1', san: 'Nxd5' };
    expect(isFreePiece({ ...free, previous })).toBe(false);
    // Had it taken only a pawn, most of the knight would still be free.
    const pawn = { fen: '6k1/5ppp/5n2/3P4/8/8/5PPP/3R2K1 b - - 0 1', san: 'Nxd5' };
    expect(isFreePiece({ ...free, previous: pawn })).toBe(true);
  });

  it('the player took something as valuable elsewhere', () => {
    const two = '6k1/5ppp/8/3n4/8/n1R5/5PPP/3R2K1 w - - 0 1';
    expect(isFreePiece({ ...free, fenBefore: two, playedUci: 'c3a3' })).toBe(false);
  });

  it('renewMotifs adds it to a stored mistake, but not beside a missed mate', () => {
    expect(renewMotifs({ ...free, motifs: ['pin'] }, null)).toEqual(['free_piece', 'pin']);
    expect(renewMotifs({ ...free, motifs: ['missed_mate'] }, null)).toEqual(['missed_mate']);
  });

  it('renewMistakeMotifs reads the move before from the game', () => {
    const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. Bxc6 a6 *';
    const m = {
      ply: 7,
      fenBefore: 'r1bqkb1r/pppp1ppp/2B2n2/4p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 4',
      playedUci: 'a7a6',
      bestLine: ['d7c6', 'd2d3'],
      motifs: [],
    };
    // White's bishop had just taken a knight, so dxc6 only takes back.
    expect(renewMistakeMotifs(m, pgn)).toEqual([]);
    // Without the game nobody can tell, so there is no label.
    expect(renewMistakeMotifs(m, undefined)).toEqual([]);
    const quiet = '1. e4 Nf6 2. e5 Nd5 3. c4 Nb6 4. d4 a6 5. c5 h6 6. a3 *';
    const chess = new Chess();
    for (const san of 'e4 Nf6 e5 Nd5 c4 Nb6 d4 a6 c5 h6'.split(' ')) chess.move(san);
    const attacked = {
      ply: 10,
      fenBefore: chess.fen(),
      playedUci: 'a2a3',
      bestLine: ['c5b6', 'c7b6'],
      motifs: [],
    };
    // cxb6 cxb6 gives back only a pawn for the knight.
    expect(renewMistakeMotifs(attacked, quiet)).toEqual(['free_piece']);
  });
});
