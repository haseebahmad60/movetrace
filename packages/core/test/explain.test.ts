import { describe, expect, it } from 'vitest';
import { explainMistake, lineSteps, explainWrongMove, tacticText } from '../src/explain';

describe('lineSteps', () => {
  it('gives SAN, the position after, and move labels', () => {
    const steps = lineSteps('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', [
      'e2e4',
      'e7e5',
      'g1f3',
    ]);
    expect(steps.map((s) => `${s.label} ${s.san}`)).toEqual(['1. e4', '1... e5', '2. Nf3']);
    expect(steps[2]!.fen).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2');
  });

  it('stops at the first illegal move', () => {
    expect(lineSteps('4k3/8/8/8/8/8/8/4K3 w - - 0 1', ['e1e2', 'e2e4'])).toHaveLength(1);
  });
});

describe('explainMistake', () => {
  // White's knight on f3 walks to d4, where the d8 queen takes it for free.
  const hanging = {
    fenBefore: '3qk3/8/8/8/8/5N2/8/6K1 w - - 0 1',
    playedUci: 'f3d4',
    bestUci: 'g1g2',
    winBefore: 50,
    winAfter: 12,
    kind: 'blunder' as const,
    motifs: ['hanging_piece' as const],
    clockBefore: 42,
    refutationLine: ['d8d4', 'g1f1'],
    bestLine: ['g1g2', 'e8e7'],
  };

  it('says what the reply takes, whether it was defended, and the material lost', () => {
    const e = explainMistake(hanging);
    expect(e.played?.san).toBe('Nd4');
    expect(e.refutation?.steps.map((s) => s.san)).toEqual(['Qxd4+', 'Kf1']);
    expect(e.sentences).toContain(
      'The best answer is Qxd4+, taking your knight on d4, which nothing defended.',
    );
    expect(e.sentences.join(' ')).toMatch(/you lose a knight \(3 points of material\)/);
    // Pattern names are kept apart from the facts (D-065).
    expect(e.sentences.join(' ')).not.toMatch(/Hanging piece/);
    expect(e.patterns.join(' ')).toMatch(/Hanging piece/);
    expect(e.sentences).toContain('You had 42 seconds on your clock for this move.');
  });

  it('does not invent a reason when the line wins no material', () => {
    const e = explainMistake({
      ...hanging,
      motifs: [],
      refutationLine: ['d8d7', 'g1g2'],
    });
    expect(e.sentences).toHaveLength(4);
    expect(e.sentences[1]).toBe("Black's best answer is Qd7.");
    expect(e.sentences[2]).toMatch(/^Instead, /);
    expect(e.sentences.join(' ')).not.toMatch(/Hanging/);
    // A small drop without a loss is called what it is.
    const small = explainMistake({
      ...hanging,
      winAfter: 38,
      motifs: [],
      refutationLine: ['d8d7', 'g1g2'],
    });
    expect(small.sentences.join(' ')).toMatch(/No material is lost in the engine's line/);
    expect(e.sentences.join(' ')).toMatch(/Instead, \S+ was better/);
  });

  it('says plainly when the line is not stored', () => {
    const e = explainMistake({ ...hanging, refutationLine: undefined, bestLine: undefined });
    expect(e.refutation).toBeNull();
    expect(e.sentences.join(' ')).toMatch(/not stored yet/);
    expect(e.sentences.join(' ')).toMatch(/Kg2 was better/);
  });

  it('a missed win names the tactic that was there', () => {
    const e = explainMistake({
      fenBefore: 'r7/7p/2k5/8/8/3B4/8/6K1 w - - 0 1',
      playedUci: 'g1g2',
      bestUci: 'd3e4',
      winBefore: 90,
      winAfter: 55,
      kind: 'missed_win',
      motifs: ['skewer'],
      clockBefore: null,
      bestLine: ['d3e4', 'c6d6', 'e4a8'],
      refutationLine: ['h7h6'],
    });
    expect(e.sentences[0]).toMatch(/winning position \(90% winning chance\)/);
    expect(e.sentences.join(' ')).toMatch(
      /Instead, Be4\+ was better\. It gives check\. Its own line wins a rook\./,
    );
    expect(e.patterns.join(' ')).toMatch(/In the better line, a skewer:/);
  });

  it('a line ending in mate says so', () => {
    const e = explainMistake({
      fenBefore: '4r1k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
      playedUci: 'd1d4',
      bestUci: 'g1f1',
      winBefore: 50,
      winAfter: 0,
      kind: 'blunder',
      motifs: ['back_rank'],
      clockBefore: null,
      refutationLine: ['e8e1'],
    });
    expect(e.sentences).toContain('The best answer is the check Re1#.');
    expect(e.sentences.join(' ')).toMatch(/ends in checkmate after 1 move\./);
  });
});

describe('patterns name the pieces (D-552)', () => {
  const patterns = (m: Partial<Parameters<typeof explainMistake>[0]> & { fenBefore: string }) =>
    explainMistake({
      playedUci: '',
      bestUci: '',
      winBefore: 60,
      winAfter: 20,
      kind: 'blunder',
      motifs: [],
      clockBefore: null,
      ...m,
    }).patterns;

  it('a fork, a skewer and a discovered attack against you', () => {
    expect(
      patterns({
        fenBefore: '8/8/2r4k/p3np1p/5N1P/1P4P1/P4P2/R5K1 w - - 0 32',
        playedUci: 'a1e1',
        bestUci: 'g1g2',
        refutationLine: ['e5f3', 'g1f1', 'f3e1', 'f1e1'],
      }),
    ).toEqual(['Fork: Nf3+ attacks your king on g1 and your rook on e1 at once.']);
    expect(
      patterns({
        fenBefore: 'rn1qkb1r/pp3ppp/5n2/3p4/4pQ2/1B3b1P/PPPP1P2/RNB1K1NR w KQkq - 1 9',
        playedUci: 'h1h2',
        bestUci: 'g1f3',
        refutationLine: ['f8d6', 'f4g5', 'd6h2'],
      }),
    ).toEqual(['Skewer: Bd6 attacks your queen on f4, and the rook on h2 stands behind it.']);
    expect(
      patterns({
        fenBefore: 'r1bqk1nr/pppp1ppp/2n5/8/1bB1P3/2p2N2/PP3PPP/RNBQK2R w KQkq - 0 6',
        playedUci: 'a2a3',
        bestUci: 'e1g1',
        refutationLine: ['c3b2', 'a3b4', 'b2a1q'],
      }),
    ).toContain(
      'Discovered attack: cxb2+ opens the line from the bishop on b4 to your king on e1.',
    );
  });

  it('two pieces of a kind are named together', () => {
    expect(
      patterns({
        fenBefore: '3rkr2/8/8/2B5/8/8/8/6K1 b - - 0 1',
        playedUci: 'e8f7',
        bestUci: 'f8f7',
        refutationLine: ['c5e7', 'f7e7'],
      }),
    ).toEqual([]);
    expect(
      tacticText(
        {
          motif: 'fork',
          san: 'Bxe7',
          ply: 0,
          targets: [
            { type: 'r', square: 'd8' },
            { type: 'r', square: 'f8' },
          ],
        },
        'your',
      ),
    ).toBe('Bxe7 attacks your rooks on d8 and f8 at once.');
  });

  it('what the better line had, and a tactic that comes later in it', () => {
    expect(
      patterns({
        fenBefore: '1r1q1rk1/p1p2pbp/5np1/2p3B1/3pPQb1/3P4/PPP1NPPP/R4RK1 w - - 0 15',
        playedUci: 'e2g3',
        bestUci: 'g5f6',
        bestLine: ['g5f6', 'd8f6', 'f4g4', 'b8b2'],
      }),
    ).toEqual([
      'In the better line, removing the defender: Bxf6 takes the knight on f6, the only guard of the bishop on g4.',
    ]);
    expect(
      patterns({
        fenBefore: 'r3kb1r/pp4pp/3p1n2/2pP4/2P2Nb1/1PN3P1/P2BqK1P/R4B1R w kq - 1 18',
        playedUci: 'f2g1',
        bestUci: 'f1e2',
        refutationLine: ['e2d2', 'c3b5', 'd2e3', 'g1g2', 'g4f3', 'g2h3', 'f3h1', 'b5c7'],
      }),
    ).toEqual([
      'Skewer: later in the line, Bf3+ attacks your king on g2, and the rook on h1 stands behind it.',
    ]);
  });

  it('a hanging piece and a back-rank mate', () => {
    expect(
      patterns({
        fenBefore: '3qk3/8/8/8/8/5N2/8/6K1 w - - 0 1',
        playedUci: 'f3d4',
        bestUci: 'g1g2',
        motifs: ['hanging_piece'],
        refutationLine: ['d8d4', 'g1f1'],
      }),
    ).toEqual(['Hanging piece: your knight on d4.']);
    expect(
      patterns({
        fenBefore: '4r1k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
        playedUci: 'd1d4',
        bestUci: 'g1f1',
        motifs: ['back_rank'],
        refutationLine: ['e8e1'],
      }),
    ).toEqual(['Back rank: Re1# is mate: your king on g1 is shut in by its own pieces.']);
  });
});

describe('trades are not losses (D-090)', () => {
  const base = {
    winBefore: 63,
    winAfter: 49,
    kind: 'mistake' as const,
    motifs: [],
    clockBefore: null,
  };

  it('counts what the played move captured', () => {
    // The bishop takes a knight and the g-pawn takes back: even, not "3 points worse off".
    const e = explainMistake({
      ...base,
      fenBefore: '4k3/6p1/5n2/6B1/8/8/8/4K3 w - - 0 1',
      playedUci: 'g5f6',
      bestUci: 'e1e2',
      refutationLine: ['g7f6', 'e1e2'],
      bestLine: ['e1e2', 'e8e7'],
    });
    const text = e.sentences.join(' ');
    expect(text).toMatch(/gxf6, taking back on f6/);
    expect(text).toMatch(/No material is lost/);
    expect(text).not.toMatch(/you lose/);
  });

  it('does not call taking back a win when the game shows it is one', () => {
    const m = {
      ...base,
      fenBefore: '4k3/5p2/4B3/8/8/8/8/4K3 b - - 0 1',
      playedUci: 'e8e7',
      bestUci: 'f7e6',
      refutationLine: ['e6f7'],
      bestLine: ['f7e6', 'e1e2'],
    };
    expect(explainMistake(m).sentences.join(' ')).toMatch(/Its own line wins a bishop/);
    const known = explainMistake(m, { uci: 'c4e6', captured: 'b' }).sentences.join(' ');
    expect(known).toMatch(/fxe6 was better\. It takes back on e6\./);
    expect(known).not.toMatch(/wins a bishop/);
  });
});

// Positions from real games where the old explanation gave a wrong reason (D-180).
describe('only true reasons (D-180)', () => {
  const base = { kind: 'mistake' as const, motifs: [], clockBefore: null };
  const text = (...a: Parameters<typeof explainMistake>) =>
    explainMistake(...a).sentences.join(' ');

  it('does not blame a loss that the better move has too', () => {
    // The knight on c3 falls to the pawn whatever White does.
    const out = text({
      ...base,
      winBefore: 40,
      winAfter: 25,
      fenBefore: '4k3/8/8/8/1p5q/2N5/8/4K2R w - - 0 1',
      playedUci: 'e1f1',
      bestUci: 'e1e2',
      refutationLine: ['b4c3'],
      bestLine: ['e1e2', 'b4c3'],
    });
    expect(out).not.toMatch(/you lose|material/);
  });

  it('says the piece was attacked already, or that the move stopped guarding it', () => {
    const queen = {
      ...base,
      winBefore: 39,
      winAfter: 6,
      fenBefore: 'rnb1kb1r/ppp2ppp/4p3/2q5/3P4/2P2Q2/PP3PPP/R1B1KBNR b KQkq - 0 7',
      playedUci: 'f8d6',
      bestUci: 'c5d5',
      refutationLine: ['d4c5', 'd6e7', 'f3g3', 'b8d7'],
      bestLine: ['c5d5', 'f3g3', 'g7g6'],
    };
    expect(text(queen)).toMatch(/The queen was already attacked before Bd6\./);
    // dxc5 wins the queen by itself. Nothing is deflected.
    expect(explainMistake(queen).patterns).toEqual([]);
    const guard = text({
      ...base,
      winBefore: 77,
      winAfter: 22,
      fenBefore: 'r1bqk2r/1p3p1p/p2p1bp1/P2pp3/4P3/2PP1Q1P/P4PP1/RN2K1NR b KQkq - 0 14',
      playedUci: 'd8a5',
      bestUci: 'd5e4',
      refutationLine: ['f3f6', 'e8g8', 'f6d6'],
      bestLine: ['d5e4', 'd3e4', 'f6e7'],
    });
    expect(guard).toMatch(/Qxa5 stopped guarding the bishop\./);
  });

  it('says when a move opened the line to a piece', () => {
    const out = text({
      ...base,
      winBefore: 55,
      winAfter: 10,
      fenBefore: 'r1bqk2r/p1ppnpb1/1p2p1pp/4P3/3P3B/1P1Q1N2/1PP2PPP/RN2K2R b KQkq - 1 10',
      playedUci: 'e7f5',
      bestUci: 'c8b7',
      refutationLine: ['h4d8', 'c8b7', 'd8c7'],
      bestLine: ['c8b7', 'b1c3', 'a7a5'],
    });
    expect(out).toMatch(/Nf5 opened the line to the queen\./);
  });

  it('does not say "nothing defended" when you can take back', () => {
    // The rook on e8 guards e3 through the rook that takes there.
    const out = text({
      ...base,
      winBefore: 60,
      winAfter: 40,
      fenBefore: '4r2k/8/8/4R3/8/4n3/7p/4K3 b - - 0 1',
      playedUci: 'h8g7',
      bestUci: 'e3g4',
      refutationLine: ['e5e3', 'e8e3'],
      bestLine: ['e3g4', 'e5e8'],
    });
    expect(out).toMatch(/taking your knight on e3\./);
  });

  it('names forced mates from the engine score, before and after', () => {
    const m = {
      ...base,
      winBefore: 98,
      winAfter: 3,
      fenBefore: '4r1k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
      playedUci: 'd1d4',
      bestUci: 'g1f1',
      refutationLine: ['e8e2'],
      bestLine: ['g1f1', 'g8f8'],
    };
    const out = text(m, null, { evalBefore: { mate: 5 }, evalAfter: { mate: -4 } });
    expect(out).toMatch(/It allows a forced checkmate in 4 moves\./);
    expect(out).toMatch(/Kf1 was better\..* It starts a forced checkmate in 5 moves\./);
  });

  it('says when taking back was the point', () => {
    const out = text(
      {
        ...base,
        winBefore: 45,
        winAfter: 20,
        fenBefore: '4k3/5p2/4B3/8/8/8/8/4K3 b - - 0 1',
        playedUci: 'e8e7',
        bestUci: 'f7e6',
        refutationLine: ['e6c4'],
        bestLine: ['f7e6', 'e1e2'],
      },
      { uci: 'c4e6', captured: 'n' },
    );
    expect(out).toMatch(/Ke7 doesn't take back the knight lost on e6\./);
  });
});

describe('explainWrongMove (D-084)', () => {
  // White queen on d1, black rook on d8 defended by nothing that matters here.
  const FEN = '3rk3/8/8/8/8/8/3P4/3QK3 w - - 0 1';
  const base = { fen: FEN, winBefore: 80, winAfter: 20, inGame: false };

  it('says what the reply takes, the material and the win chance, never the answer', () => {
    const out = explainWrongMove({
      ...base,
      fen: '3rk3/8/8/3p4/8/8/8/3QK3 w - - 0 1',
      uci: 'd1d5',
      line: ['d8d5'],
    });
    expect(out).toEqual([
      'The best answer is Rxd5, taking your queen on d5, which nothing defended.',
      "In the engine's line you lose a queen for a pawn (8 points of material).",
      'Your winning chance goes from 80% to 20%.',
    ]);
  });

  it('names the game move, and gives no numbers for it', () => {
    const out = explainWrongMove({ ...base, uci: 'd2d4', line: ['e8e7'], inGame: true });
    expect(out).toEqual(['d4 is the move you played in the game.', "Black's best answer is Ke7."]);
  });

  it('handles stalemate, an empty line and an illegal move', () => {
    const stale = explainWrongMove({
      ...base,
      fen: '7k/8/5K2/6Q1/8/8/8/8 w - - 0 1',
      uci: 'g5g6',
      line: [],
    });
    expect(stale).toEqual(['Qg6 is stalemate, so the game is a draw.']);
    expect(explainWrongMove({ ...base, uci: 'd2d4', line: [], winAfter: 80 })).toEqual([]);
    expect(explainWrongMove({ ...base, uci: 'd2d7', line: [] })).toEqual([]);
  });
});

describe('a sacrifice is explained by what follows (D-501)', () => {
  // 5... Bg4 in the Sicilian: the pawn on f7 is not the point.
  const bg4 = {
    fen: 'r1bqkbnr/1p2pppp/p1np4/2p5/2B1P3/P2P1N2/1PP2PPP/RNBQK2R b KQkq - 0 5',
    uci: 'c8g4',
    winBefore: 50,
    winAfter: 33,
    inGame: false,
  };

  it('says what comes after the piece is taken', () => {
    const line = ['c4f7', 'e8f7', 'f3g5', 'f7e8', 'd1g4'];
    expect(explainWrongMove({ ...bg4, line })).toContain(
      'It gives up a bishop: after Kxf7 comes Ng5+. Then Qxg4 takes your bishop.',
    );
  });

  it('says nothing more when only the first reply is known', () => {
    const text = explainWrongMove({ ...bg4, line: ['c4f7'] }).join(' ');
    expect(text).toContain('Bxf7+');
    expect(text).not.toContain('gives up');
  });

  it('does not call a queen trade a sacrifice', () => {
    const line = ['d1d4', 'd8d4', 'c3d4'];
    const fen = '3qk3/8/8/8/3p4/2P5/7p/3QK3 b - - 0 1';
    const text = explainWrongMove({ ...bg4, fen, uci: 'e8e7', line: line }).join(' ');
    expect(text).toContain('Qxd4');
    expect(text).not.toContain('gives up');
  });
});
