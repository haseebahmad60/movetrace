import { describe, expect, it } from 'vitest';
import { mistakeInsights } from '../src/insights';
import type { Mistake } from '../src/mistakes';

function mistake(over: Partial<Mistake>): Mistake {
  return {
    gameId: 'g',
    ply: 20,
    fenBefore: '',
    playedSan: 'e4',
    playedUci: 'e2e4',
    bestUci: 'd2d4',
    kind: 'mistake',
    winBefore: 50,
    winAfter: 25,
    drop: 25,
    phase: 'middlegame',
    clockSeconds: null,
    positionKey: '',
    structureKey: '',
    motifs: [],
    ...over,
  };
}

describe('mistakeInsights', () => {
  it('says nothing with fewer than 5 mistakes', () => {
    expect(mistakeInsights([mistake({}), mistake({})])).toEqual([]);
  });

  it('finds the phase where serious errors cluster', () => {
    const list = [
      mistake({ kind: 'blunder', phase: 'endgame' }),
      mistake({ kind: 'blunder', phase: 'endgame' }),
      mistake({ kind: 'missed_win', phase: 'endgame' }),
      mistake({ kind: 'blunder', phase: 'opening' }),
      mistake({}),
    ];
    const texts = mistakeInsights(list).map((i) => i.text);
    expect(texts).toContain('75% of your blunders and missed wins happen in the endgame.');
  });

  it('reports time trouble only when it is common', () => {
    const fast = Array.from({ length: 4 }, () => mistake({ clockSeconds: 20 }));
    const slow = Array.from({ length: 4 }, () => mistake({ clockSeconds: 300 }));
    const texts = mistakeInsights([...fast, ...slow]).map((i) => i.text);
    expect(texts).toContain('50% of your mistakes come with under a minute on your clock.');

    const calm = [mistake({ clockSeconds: 20 }), ...slow, ...slow];
    expect(mistakeInsights(calm).some((i) => i.text.includes('minute'))).toBe(false);
  });

  it('names the most common motif and puts the strongest line first', () => {
    const list = Array.from({ length: 5 }, (_, i) =>
      mistake({ motifs: i < 4 ? ['hanging_piece'] : ['fork'] }),
    );
    const out = mistakeInsights(list);
    expect(out.map((i) => i.text)).toContain('In 80% of your mistakes you leave a piece hanging.');
    expect(out[0]!.share).toBeGreaterThanOrEqual(out[out.length - 1]!.share);
  });
});
