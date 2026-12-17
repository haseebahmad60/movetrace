import { describe, expect, it } from 'vitest';
import {
  firstErrors,
  moveCount,
  openingHighlights,
  openingReport,
  openingTree,
  openingVariation,
  performanceRating,
  pgnSans,
  variations,
  type GameStat,
} from '../src';

const PGN = `[Event "Live Chess"]
[ECOUrl "https://www.chess.com/openings/Sicilian-Defense-Najdorf-Variation-6.Be3"]

1. e4 {[%clk 0:09:58.1]} 1... c5 {[%clk 0:09:57]} 2. Nf3 (2. Nc3 Nc6) 2... d6 $1 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3 e5 7. O-O-O+ 1-0`;

let n = 0;
function game(p: Partial<GameStat>): GameStat {
  return {
    id: `g${n++}`,
    playedAt: 0,
    timeClass: 'rapid',
    color: 'white',
    result: 'win',
    accuracy: null,
    depth: null,
    blunders: 0,
    errors: 0,
    motifs: [],
    opening: 'Sicilian Defense',
    ...p,
  };
}

describe('reading PGN moves', () => {
  it('skips headers, clocks, variations, move numbers, NAGs and the result', () => {
    expect(pgnSans(PGN)).toEqual([
      'e4',
      'c5',
      'Nf3',
      'd6',
      'd4',
      'cxd4',
      'Nxd4',
      'Nf6',
      'Nc3',
      'a6',
      'Be3',
      'e5',
      'O-O-O+',
    ]);
    expect(moveCount(PGN)).toBe(7);
    expect(moveCount('')).toBe(0);
  });

  it('names the variation without move numbers', () => {
    expect(openingVariation(PGN)).toBe('Sicilian Defense Najdorf Variation');
    expect(openingVariation('[ECO "B90"]')).toBeNull();
  });
});

describe('openingTree', () => {
  const games = [
    game({ sans: ['e4', 'c5', 'Nf3'], result: 'win' }),
    game({ sans: ['e4', 'c5', 'Nc3'], result: 'loss' }),
    game({ sans: ['e4', 'e5', 'Nf3'], result: 'draw' }),
    game({ sans: ['d4', 'd5'], result: 'win' }),
    game({ sans: ['e4', 'c5'], color: 'black', result: 'loss' }),
  ];

  it('counts your next moves with their score, most played first', () => {
    const root = openingTree(games, 'white', []);
    expect(root.map((m) => [m.san, m.games, m.scorePct, m.yours])).toEqual([
      ['e4', 3, 50, true],
      ['d4', 1, 100, true],
    ]);
    const reply = openingTree(games, 'white', ['e4']);
    expect(reply.map((m) => [m.san, m.games, m.yours])).toEqual([
      ['c5', 2, false],
      ['e5', 1, false],
    ]);
    expect(openingTree(games, 'white', ['e4', 'c5']).map((m) => m.san)).toEqual(['Nc3', 'Nf3']);
  });

  it('as Black, your first move is the second ply', () => {
    expect(openingTree(games, 'black', ['e4'])[0]).toMatchObject({ san: 'c5', yours: true });
  });
});

describe('performance, first errors, variations', () => {
  it('performance rating is average opponent + 400 x (wins - losses) / games', () => {
    expect(
      performanceRating([
        game({ opponentRating: 1400, result: 'win' }),
        game({ opponentRating: 1600, result: 'loss' }),
        game({ opponentRating: 1500, result: 'win' }),
      ]),
    ).toBe(1633);
    expect(performanceRating([game({})])).toBeNull();
  });

  it('median move of the first error, and the share of early ones', () => {
    const r = firstErrors([
      game({ accuracy: 80, firstErrorPly: 10 }), // move 6
      game({ accuracy: 80, firstErrorPly: 41 }), // move 21
      game({ accuracy: 80, firstErrorPly: 20 }), // move 11
      game({ accuracy: 90, firstErrorPly: null }),
      game({ accuracy: null, firstErrorPly: 2 }),
    ]);
    expect(r).toEqual({ analyzed: 4, medianMove: 11, earlyPct: 50 });
  });

  it('groups variations', () => {
    const v = variations([
      game({ variation: 'A', result: 'win' }),
      game({ variation: 'A', result: 'loss' }),
      game({ variation: 'B', result: 'win' }),
      game({ variation: null }),
    ]);
    expect(v.map((x) => [x.variation, x.games, x.scorePct])).toEqual([
      ['A', 2, 50],
      ['B', 1, 100],
    ]);
  });
});

describe('openingHighlights', () => {
  it('best, worst and earliest errors, with at least 5 games each', () => {
    const many = (k: number, p: Partial<GameStat>) => Array.from({ length: k }, () => game(p));
    const games = [
      ...many(5, { opening: 'Italian Game', result: 'win', accuracy: 80, firstErrorPly: 40 }),
      ...many(6, { opening: 'French Defense', result: 'loss', accuracy: 70, firstErrorPly: 8 }),
      ...many(2, { opening: 'Rare Opening', result: 'loss' }),
    ];
    expect(openingHighlights(games).map((h) => [h.kind, h.opening, h.medianMove])).toEqual([
      ['best', 'Italian Game', 21],
      ['worst', 'French Defense', 5],
      ['early_errors', 'French Defense', 5],
    ]);
    expect(openingHighlights(many(4, {}))).toEqual([]);
  });
});

describe('openingHighlights follow the page filters (D-073)', () => {
  const many = (k: number, p: Partial<GameStat>) => Array.from({ length: k }, () => game(p));
  // White: Italian (wins) in rapid, London (losses) in blitz.
  // Black: Sicilian (wins) in blitz, French (losses) in rapid.
  const games = [
    ...many(5, { color: 'white', timeClass: 'rapid', opening: 'Italian Game', result: 'win' }),
    ...many(5, { color: 'white', timeClass: 'blitz', opening: 'London System', result: 'loss' }),
    ...many(6, { color: 'black', timeClass: 'blitz', opening: 'Sicilian Defense', result: 'win' }),
    ...many(5, { color: 'black', timeClass: 'rapid', opening: 'French Defense', result: 'loss' }),
  ];
  const ids = (opts: Parameters<typeof openingHighlights>[1]) =>
    openingHighlights(games, opts).map((h) => `${h.kind}:${h.color}|${h.opening}`);

  it('White, all time controls: only White openings', () => {
    expect(ids({ color: 'white' })).toEqual([
      'best:white|Italian Game',
      'worst:white|London System',
    ]);
  });

  it('Black, all time controls: only Black openings', () => {
    expect(ids({ color: 'black' })).toEqual([
      'best:black|Sicilian Defense',
      'worst:black|French Defense',
    ]);
  });

  it('both colors, blitz: only blitz games of either color', () => {
    expect(ids({ timeClass: 'blitz' })).toEqual([
      'best:black|Sicilian Defense',
      'worst:white|London System',
    ]);
  });

  it('White, rapid: one opening, so no separate worst', () => {
    expect(ids({ color: 'white', timeClass: 'rapid' })).toEqual(['best:white|Italian Game']);
  });

  it('no filters: the combined results come back', () => {
    // London and French both score 0%; the one listed last of the ties is the worst.
    expect(ids({})).toEqual(['best:black|Sicilian Defense', 'worst:black|French Defense']);
    expect(ids(undefined)).toEqual(ids({}));
  });

  it('every highlight names a row the table shows under the same filters', () => {
    const combos = [
      {},
      { color: 'white' as const },
      { color: 'black' as const },
      { timeClass: 'blitz' as const },
      { color: 'white' as const, timeClass: 'rapid' as const },
      { color: 'black' as const, timeClass: 'bullet' as const },
    ];
    for (const opts of combos) {
      const rows = new Set(openingReport(games, opts).map((r) => `${r.color}|${r.opening}`));
      for (const h of openingHighlights(games, opts))
        expect(rows.has(`${h.color}|${h.opening}`)).toBe(true);
    }
  });
});
