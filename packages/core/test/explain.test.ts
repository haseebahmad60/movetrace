import { describe, expect, it } from 'vitest';
import { explainMistake, lineSteps } from '../src/explain';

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
    clockSeconds: 42,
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
    expect(e.sentences.join(' ')).toMatch(/3 points of material worse off/);
    // Pattern names are kept apart from the facts (D-065).
    expect(e.sentences.join(' ')).not.toMatch(/Hanging piece/);
    expect(e.patterns.join(' ')).toMatch(/Hanging piece/);
    expect(e.sentences).toContain('You had 42 seconds left on your clock.');
  });

  it('does not invent a reason when the line wins no material', () => {
    const e = explainMistake({
      ...hanging,
      motifs: [],
      refutationLine: ['d8d7', 'g1g2'],
    });
    expect(e.sentences.join(' ')).toMatch(/wins no material/);
    expect(e.sentences.join(' ')).not.toMatch(/Hanging/);
    // Each line says which move it follows, so "no material" after the played move is
    // never read as being about the better move's line.
    expect(e.sentences.join(' ')).toMatch(/After your Nd4, the engine's line wins no material/);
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
      clockSeconds: null,
      bestLine: ['d3e4', 'c6d6', 'e4a8'],
      refutationLine: ['h7h6'],
    });
    expect(e.sentences[0]).toMatch(/winning position \(90% winning chance\)/);
    expect(e.sentences.join(' ')).toMatch(/Instead, Be4\+ was better\. Its own line wins 5 points/);
    expect(e.patterns.join(' ')).toMatch(/uses a skewer/);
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
      clockSeconds: null,
      refutationLine: ['e8e1'],
    });
    expect(e.sentences).toContain('The best answer is the check Re1#.');
    expect(e.sentences.join(' ')).toMatch(/ends in checkmate after 1 move\./);
  });
});
