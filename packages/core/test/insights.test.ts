import { describe, expect, it } from 'vitest';
import { mistakeInsights, rankScore, reliabilityOf } from '../src/insights';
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

  it('finds the phase where serious errors cluster, with the sample size', () => {
    const list = [
      mistake({ kind: 'blunder', phase: 'endgame' }),
      mistake({ kind: 'blunder', phase: 'endgame' }),
      mistake({ kind: 'missed_win', phase: 'endgame' }),
      mistake({ kind: 'blunder', phase: 'opening' }),
      mistake({}),
    ];
    const phase = mistakeInsights(list).find((i) => i.id === 'phase:endgame')!;
    expect(phase.text).toBe('3 of your 4 blunders and missed wins (75%) happen in the endgame.');
    expect(phase.filter).toEqual({ phase: 'endgame', serious: true });
    expect(phase.practiceLabel).toBe('Practice endgame errors');
  });

  it('reports time trouble only when it is common', () => {
    const fast = Array.from({ length: 4 }, () => mistake({ clockSeconds: 20 }));
    const slow = Array.from({ length: 4 }, () => mistake({ clockSeconds: 300 }));
    const time = mistakeInsights([...fast, ...slow]).find((i) => i.id === 'time')!;
    expect(time.text).toBe(
      '4 of your 8 timed mistakes (50%) came with under a minute on your clock.',
    );
    expect(time.filter).toEqual({ timePressure: true });

    const calm = [mistake({ clockSeconds: 20 }), ...slow, ...slow];
    expect(mistakeInsights(calm).some((i) => i.id === 'time')).toBe(false);
  });

  it('gives each motif with 3+ examples a line and a practice filter', () => {
    const list = Array.from({ length: 6 }, (_, i) =>
      mistake({ motifs: i < 4 ? ['hanging_piece'] : ['fork'] }),
    );
    const out = mistakeInsights(list);
    const hanging = out.find((i) => i.id === 'motif:hanging_piece')!;
    expect(hanging.text).toBe('You leave a piece hanging in 4 of your 6 mistakes (67%).');
    expect(hanging.filter).toEqual({ motif: 'hanging_piece' });
    expect(hanging.practiceLabel).toBe('Practice hanging piece mistakes');
    // Two forks is too few to call a weakness.
    expect(out.some((i) => i.id === 'motif:fork')).toBe(false);
  });

  it('ranks by frequency, cost and how many examples back it', () => {
    // 3 costly pins out of 40 vs 30 cheaper forks out of 40.
    const list = [
      ...Array.from({ length: 3 }, () => mistake({ motifs: ['pin'], drop: 60 })),
      ...Array.from({ length: 30 }, () => mistake({ motifs: ['fork'], drop: 25 })),
      ...Array.from({ length: 7 }, () => mistake({})),
    ];
    const out = mistakeInsights(list);
    const ids = out.map((i) => i.id);
    expect(ids.indexOf('motif:fork')).toBeLessThan(ids.indexOf('motif:pin'));
    expect(out.find((i) => i.id === 'motif:pin')!.reliability).toBe('low');
    expect(out.find((i) => i.id === 'motif:fork')!.reliability).toBe('high');
  });

  it('reliability and score helpers', () => {
    expect(reliabilityOf(5)).toBe('low');
    expect(reliabilityOf(6)).toBe('medium');
    expect(reliabilityOf(15)).toBe('high');
    expect(rankScore(50, 40, 15)).toBe(20);
    expect(rankScore(50, 40, 3)).toBe(4);
  });
});

describe('the weakest phase by rate (D-085)', () => {
  const many = (n: number, phase: Mistake['phase'], over: Partial<Mistake> = {}) =>
    Array.from({ length: n }, () => mistake({ kind: 'blunder', phase, ...over }));
  const games = (moves: Record<Mistake['phase'], number>) => ({ gameIds: new Set(['g']), moves });
  const phaseOf = (list: Mistake[], m?: Parameters<typeof mistakeInsights>[1]) =>
    mistakeInsights(list, m).find((i) => i.id.startsWith('phase:'));

  it('picks the phase with the highest rate, not the longest one', () => {
    // More errors in the middlegame, but the endgame has a sixth of the moves.
    const list = [...many(12, 'middlegame'), ...many(6, 'endgame')];
    expect(phaseOf(list)?.id).toBe('phase:middlegame');
    const i = phaseOf(list, games({ opening: 400, middlegame: 600, endgame: 100 }))!;
    expect(i.id).toBe('phase:endgame');
    expect(i.text).toBe(
      'You go wrong most often in the endgame: 6.0 blunders and missed wins per 100 of your moves, against 1.2 in the rest of the game (6 of 18).',
    );
    expect(i.filter).toEqual({ phase: 'endgame', serious: true });
  });

  it('says nothing when no phase stands out', () => {
    const list = [...many(5, 'opening'), ...many(5, 'middlegame'), ...many(5, 'endgame')];
    expect(phaseOf(list, games({ opening: 100, middlegame: 100, endgame: 100 }))).toBeUndefined();
  });

  it('ignores a phase with too few moves, and mistakes from games not counted', () => {
    const list = [...many(5, 'middlegame'), ...many(3, 'endgame')];
    expect(phaseOf(list, games({ opening: 200, middlegame: 100, endgame: 49 }))?.id).toBe(
      'phase:middlegame',
    );
    const other = many(9, 'endgame', { gameId: 'not counted' });
    expect(
      phaseOf(
        [...other, ...many(5, 'middlegame')],
        games({ opening: 200, middlegame: 100, endgame: 100 }),
      ),
    ).toMatchObject({ id: 'phase:middlegame', total: 5 });
  });
});
