import { describe, expect, it } from 'vitest';
import type { GameFacts, MoveFact } from '../src/game-facts';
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

  it('does not list how many mistakes are blunders: everyone has some', () => {
    const list = Array.from({ length: 20 }, () => mistake({ kind: 'blunder' }));
    expect(mistakeInsights(list)).toEqual([]);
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

/** `n` moves of one side, of which the first `errors` are serious errors. */
function moves(n: number, errors: number, over: Partial<MoveFact>): MoveFact[] {
  return Array.from({ length: n }, (_, i) => ({
    mine: true,
    phase: 'middlegame' as const,
    piece: 'pawn' as const,
    accuracy: 90,
    error: i < errors,
    serious: i < errors,
    tookChance: null,
    gotAway: null,
    winBefore: 50,
    material: 0,
    queens: true,
    clock: 300,
    clockShare: null,
    spent: null,
    ...over,
  }));
}

/** Twenty games with the same moves, against an opponent of the same rating. */
function games(list: MoveFact[], over: Partial<GameFacts> = {}): GameFacts[] {
  return Array.from({ length: 20 }, (_, i) => ({
    id: `g${i}`,
    playedAt: i,
    timeClass: 'rapid',
    depth: 12,
    color: 'white',
    result: 'win',
    playerRating: 1500,
    opponentRating: 1500,
    ending: null,
    castling: 'none',
    opponentCastling: 'none',
    opening: null,
    iWasWinning: false,
    theyWereWinning: false,
    moves: list,
    ...over,
  }));
}

describe('weak phases against the opponents (D-191)', () => {
  const list = Array.from({ length: 20 }, () => mistake({ kind: 'blunder', phase: 'endgame' }));
  const endgame = (mine: number, theirs: number) => [
    ...moves(20, mine, { phase: 'endgame' }),
    ...moves(20, theirs, { phase: 'endgame', mine: false }),
  ];

  it('names a phase where the player errs more than their opponents', () => {
    const [i] = mistakeInsights(list, games(endgame(2, 1)));
    expect(i).toMatchObject({
      id: 'phase:endgame',
      text: 'You go wrong more often than your opponents in the endgame: 10.0 blunders and missed wins per 100 moves, against their 5.0.',
      filter: { phase: 'endgame', serious: true },
      practiceLabel: 'Practice endgame errors',
      count: 20,
    });
  });

  it('says nothing when the opponents err as often or more', () => {
    expect(mistakeInsights(list, games(endgame(1, 1)))).toEqual([]);
    expect(mistakeInsights(list, games(endgame(1, 2)))).toEqual([]);
  });

  it('says nothing without games to compare with, or against much stronger opponents', () => {
    expect(mistakeInsights(list)).toEqual([]);
    expect(mistakeInsights(list, games(endgame(2, 1), { opponentRating: 1900 }))).toEqual([]);
  });

  it('needs enough moves on both sides', () => {
    const few = games(endgame(2, 1)).slice(0, 2);
    expect(mistakeInsights(list, few)).toEqual([]);
  });
});

describe('time pressure against the same player with more time (D-191)', () => {
  const list = Array.from({ length: 10 }, () => mistake({ clockSeconds: 20 }));

  it('speaks up when a low clock really costs more', () => {
    const facts = games([...moves(20, 1, { clock: 300 }), ...moves(10, 2, { clock: 20 })]);
    expect(mistakeInsights(list, facts)).toMatchObject([
      {
        id: 'time',
        text: 'With under a minute on your clock you make 20.0 errors per 100 moves, against 5.0 with more time.',
        filter: { timePressure: true },
      },
    ]);
  });

  it('says nothing when the clock makes no difference', () => {
    const facts = games([...moves(20, 2, { clock: 300 }), ...moves(10, 1, { clock: 20 })]);
    expect(mistakeInsights(list, facts)).toEqual([]);
  });

  it('says nothing about one-minute games, where every move is under a minute', () => {
    expect(mistakeInsights(list, games(moves(30, 5, { clock: 20 })))).toEqual([]);
  });
});
