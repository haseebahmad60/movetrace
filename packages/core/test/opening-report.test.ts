import { describe, expect, it } from 'vitest';
import { openingReport } from '../src/opening-report';
import type { GameStat } from '../src/trends';

let n = 0;
const game = (over: Partial<GameStat>): GameStat => ({
  id: `g${++n}`,
  playedAt: n,
  timeClass: 'blitz',
  color: 'white',
  result: 'win',
  accuracy: 80,
  depth: 14,
  blunders: 1,
  errors: 2,
  motifs: [],
  opening: 'Italian Game',
  ...over,
});

describe('openingReport', () => {
  const games = [
    game({ result: 'win', motifs: ['fork', 'pin'] }),
    game({ result: 'loss', accuracy: 60, motifs: ['fork'] }),
    game({ result: 'draw', accuracy: null, depth: null }),
    game({ opening: 'Sicilian Defense', color: 'black', result: 'loss' }),
    game({ opening: null }),
    game({ opening: 'Italian Game', color: 'black' }),
  ];

  it('groups by opening and color, with record, accuracy and top tactics', () => {
    const rows = openingReport(games);
    const italian = rows.find((r) => r.opening === 'Italian Game' && r.color === 'white')!;
    expect(italian).toMatchObject({
      games: 3,
      wins: 1,
      draws: 1,
      losses: 1,
      scorePct: 50,
      analyzed: 2,
      accuracy: 70,
      blundersPerGame: 1,
      reliability: 'low',
    });
    expect(italian.topMotifs[0]).toEqual({ motif: 'fork', count: 2 });
    // White and Black Italians are separate rows; games without a name are skipped.
    expect(rows).toHaveLength(3);
    expect(rows[0]).toBe(italian);
  });

  it('filters by color, time control and minimum games', () => {
    expect(openingReport(games, { color: 'black' }).map((r) => r.opening)).toEqual([
      'Italian Game',
      'Sicilian Defense',
    ]);
    expect(openingReport(games, { timeClass: 'rapid' })).toEqual([]);
    expect(openingReport(games, { minGames: 2 })).toHaveLength(1);
  });
});
