import { describe, expect, it } from 'vitest';
import {
  canCombine,
  compareRatios,
  DIMENSIONS,
  insight,
  METRICS,
  peerReport,
  type Part,
} from '../src/chess-insights';
import type { GameFacts, MoveFact } from '../src/game-facts';
import { seededRng } from '../src/random';

const move = (over: Partial<MoveFact> = {}): MoveFact => ({
  mine: true,
  phase: 'middlegame',
  piece: 'pawn',
  accuracy: 90,
  error: false,
  tookChance: null,
  clock: 100,
  clockShare: 50,
  spent: 5,
  ...over,
});

const facts = (i: number, over: Partial<GameFacts> = {}): GameFacts => ({
  id: `g${i}`,
  playedAt: new Date(2026, 10, 1 + (i % 28), 13).getTime(),
  timeClass: 'rapid',
  depth: 14,
  color: 'white',
  result: 'win',
  playerRating: 1500,
  opponentRating: 1500,
  ending: 'checkmate',
  castling: 'kingside',
  iWasWinning: true,
  theyWereWinning: false,
  moves: [],
  ...over,
});

const times = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));

describe('compareRatios', () => {
  it('gives both ratios and their difference', () => {
    const d = compareRatios([
      { a: { sum: 10, n: 2 }, b: { sum: 9, n: 3 } },
      { a: { sum: 2, n: 1 }, b: { sum: 1, n: 1 } },
    ]);
    expect(d.a).toBe(4);
    expect(d.b).toBe(2.5);
    expect(d.diff).toBe(1.5);
  });

  it('equals the textbook standard error when every game counts once', () => {
    const xs = [3, 5, 8, 4];
    const d = compareRatios(xs.map((x) => ({ a: { sum: x, n: 1 }, b: { sum: 0, n: 1 } })));
    const variance = xs.reduce((s, x) => s + (x - 5) ** 2, 0) / 3;
    expect(d.se).toBeCloseTo(Math.sqrt(variance / 4), 10);
  });

  it('is not fooled by many moves in few games', () => {
    // 20 games, 40 moves each. All moves of a game share its good or bad day, and there is
    // no real difference between the sides. Counting the 800 moves as independent would
    // call most of these clear.
    const random = seededRng(3);
    let clear = 0;
    let naive = 0;
    const rounds = 400;
    for (let r = 0; r < rounds; r++) {
      const pairs = times(20, () => {
        const part = (): Part => ({ sum: 40 * (random() - 0.5), n: 40 });
        return { a: part(), b: part() };
      });
      const d = compareRatios(pairs);
      if (Math.abs(d.diff!) > 2.5 * d.se!) clear++;
      if (Math.abs(d.diff!) > (2.5 * d.se!) / Math.sqrt(40)) naive++;
    }
    expect(clear / rounds).toBeLessThan(0.04);
    expect(naive / rounds).toBeGreaterThan(0.5);
  });

  it('handles an empty side', () => {
    expect(compareRatios([{ a: { sum: 1, n: 1 }, b: { sum: 0, n: 0 } }])).toMatchObject({
      a: 1,
      b: null,
      diff: null,
    });
    expect(compareRatios([]).a).toBe(null);
  });
});

describe('insight', () => {
  const games = times(20, (i) =>
    facts(i, {
      moves: [
        ...times(5, () => move({ phase: 'opening', accuracy: 95 + (i % 3) })),
        ...times(5, () => move({ phase: 'endgame', accuracy: 70 + (i % 4), error: true })),
        // The opponent's moves never count here.
        ...times(5, () => move({ mine: false, phase: 'endgame', accuracy: 0 })),
      ],
    }),
  );

  it('splits the moves of each game, and says which group stands out', () => {
    const r = insight(games, 'accuracy', 'phase');
    expect(r.groups.map((g) => [g.key, g.clear, g.n, g.games])).toEqual([
      ['opening', 'higher', 100, 20],
      ['endgame', 'lower', 100, 20],
    ]);
    expect(r.groups[1]!.value).toBe(71.5);
    expect(r.groups[1]!.rest).toBe(r.groups[0]!.value);
    expect(insight(games, 'errors', 'phase').groups.map((g) => g.value)).toEqual([0, 100]);
  });

  it('marks small groups and never calls them clear', () => {
    const r = insight(games.slice(0, 5), 'accuracy', 'phase');
    expect(r.groups.every((g) => g.small && g.clear === null)).toBe(true);
  });

  it('splits whole games: score by opponent strength', () => {
    const list = times(30, (i) =>
      facts(i, {
        opponentRating: i < 15 ? 1400 : 1600,
        result: i < 15 ? 'win' : i % 2 ? 'loss' : 'draw',
        moves: [move()],
      }),
    );
    const r = insight(list, 'score', 'opponent');
    expect(r.groups.map((g) => [g.key, g.games])).toEqual([
      ['weaker', 15],
      ['stronger', 15],
    ]);
    expect(r.groups[0]).toMatchObject({ value: 100, clear: 'higher' });
  });

  it('leaves out moves without a clock, and games without a rating', () => {
    const list = [facts(1, { playerRating: null, moves: [move({ clock: null, spent: null })] })];
    expect(insight(list, 'accuracy', 'timeLeft').groups).toEqual([]);
    expect(insight(list, 'score', 'opponent').games).toBe(0);
    expect(insight(list, 'moveTime', 'phase')).toMatchObject({ groups: [], overall: null });
  });

  it('works for every allowed pair, and orders months by date', () => {
    for (const m of METRICS)
      for (const d of DIMENSIONS)
        if (canCombine(m.id, d.id)) expect(() => insight(games, m.id, d.id)).not.toThrow();
    expect(canCombine('score', 'phase')).toBe(false);
    const two = [
      facts(1, { playedAt: new Date(2026, 1, 3).getTime(), moves: [move()] }),
      facts(2, { playedAt: new Date(2025, 11, 3).getTime(), moves: [move()] }),
    ];
    expect(insight(two, 'score', 'month').groups.map((g) => g.label)).toEqual([
      'Dec 2025',
      'Feb 2026',
    ]);
  });
});

describe('peerReport', () => {
  const list = times(24, (i) =>
    facts(i, {
      result: i % 2 ? 'win' : 'loss',
      theyWereWinning: true,
      opponentRating: 1500 + (i % 5) * 10,
      moves: [
        ...times(6, () => move({ accuracy: 92 + (i % 3), clockShare: 30 + (i % 4) })),
        ...times(6, () => move({ mine: false, accuracy: 80 + (i % 4), clockShare: 60 })),
      ],
    }),
  );

  it('compares both sides of the same games and says who is ahead', () => {
    const r = peerReport(list);
    const row = (id: string) => r.rows.find((x) => x.id === id)!;
    expect(r).toMatchObject({ games: 24, leftOut: 0, yourRating: 1500 });
    expect(row('accuracy')).toMatchObject({ you: 93, them: 81.5, verdict: 'ahead' });
    expect(row('clock').verdict).toBe('behind');
    // I won half of my winning positions, and so did they.
    expect(row('conversion')).toMatchObject({ you: 50, them: 50, verdict: null });
    // No opening moves at all: no row, instead of a zero.
    expect(row('opening')).toBeUndefined();
  });

  it('keeps only opponents of about the same rating', () => {
    const r = peerReport([
      ...list,
      facts(90, { opponentRating: 1700 }),
      facts(91, { opponentRating: null }),
    ]);
    expect(r).toMatchObject({ games: 24, leftOut: 2 });
  });

  it('is empty without games', () => {
    expect(peerReport([])).toMatchObject({ games: 0, yourRating: null, rows: [] });
  });
});
