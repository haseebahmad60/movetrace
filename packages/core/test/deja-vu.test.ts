import { describe, expect, it } from 'vitest';
import { pliesFromPgn } from '../src/game';
import { positionKey } from '../src/position-key';
import {
  filterGames,
  lostEndgamePlies,
  repeatedPositions,
  repeatedStructures,
  type DejaVuGame,
} from '../src/deja-vu';

function game(
  id: string,
  pgn: string,
  result: DejaVuGame['result'],
  color: DejaVuGame['color'] = 'white',
): DejaVuGame {
  return { id, color, result, fens: pliesFromPgn(pgn).map((p) => p.fenBefore) };
}

// Same Italian Game opening reached in three games, then they split.
const ITALIAN = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 6. O-O O-O';
const games = [
  game('g1', `${ITALIAN} 7. Re1 a6 *`, 'win'),
  game('g2', `${ITALIAN} 7. a4 a5 *`, 'loss'),
  game('g3', `${ITALIAN} 7. Bb3 a6 *`, 'draw'),
  game('g4', '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6 *', 'win'),
];

describe('repeatedPositions', () => {
  it('finds positions reached in 3+ games, with the record', () => {
    const found = repeatedPositions(games, [], { minPly: 10, minGames: 3 });
    expect(found.length).toBeGreaterThan(0);
    const top = found[0]!;
    expect(top.games).toBe(3);
    expect(top.gameIds.sort()).toEqual(['g1', 'g2', 'g3']);
    expect(top.record).toEqual({ wins: 1, draws: 1, losses: 1 });
    expect(top.scorePct).toBe(50);
  });

  it('ignores the early plies', () => {
    const found = repeatedPositions(games, [], { minPly: 10, minGames: 3 });
    const startKey = positionKey('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    expect(found.map((f) => f.key)).not.toContain(`white|${startKey}`);
  });

  it('keeps White and Black experiences apart', () => {
    const asBlack = game('b1', `${ITALIAN} 7. h3 h6 *`, 'loss', 'black');
    const found = repeatedPositions([...games, asBlack], [], { minPly: 10, minGames: 3 });
    expect(found[0]!.games).toBe(3);
    expect(found[0]!.color).toBe('white');
  });

  it('counts mistakes made in a repeated position', () => {
    const first = repeatedPositions(games, [], { minPly: 10, minGames: 3 })[0]!;
    const found = repeatedPositions(games, [first.key, first.key], { minPly: 10, minGames: 3 });
    expect(found.find((f) => f.key === first.key)?.mistakes).toBe(2);
  });

  it('counts a position once per game even if it repeats inside the game', () => {
    const shuffle = game('rep', '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 *', 'draw');
    const found = repeatedPositions([shuffle], [], { minPly: 0, minGames: 1 });
    expect(Math.max(...found.map((f) => f.games))).toBe(1);
  });
});

describe('repeatedStructures', () => {
  it('matches the same pawns even with different pieces', () => {
    const found = repeatedStructures(games, [], { minPly: 10, minGames: 3 });
    expect(found[0]?.games).toBe(3);
  });
});

describe('filterGames', () => {
  const g = (id: string, extra: Partial<DejaVuGame>): DejaVuGame => ({
    id,
    color: 'white',
    result: 'win',
    fens: [],
    timeClass: 'blitz',
    playedAt: 1000,
    opening: 'Italian Game',
    ...extra,
  });
  const games = [
    g('a', {}),
    g('b', { color: 'black', result: 'loss' }),
    g('c', { timeClass: 'rapid', playedAt: 5000, opening: 'Sicilian Defense' }),
  ];
  const ids = (f: Parameters<typeof filterGames>[1]) => filterGames(games, f).map((x) => x.id);

  it('keeps everything with no filter', () => {
    expect(ids({})).toEqual(['a', 'b', 'c']);
  });

  it('filters by each field, and by several at once', () => {
    expect(ids({ color: 'black' })).toEqual(['b']);
    expect(ids({ timeClass: 'rapid' })).toEqual(['c']);
    expect(ids({ since: 2000 })).toEqual(['c']);
    expect(ids({ opening: 'Italian Game' })).toEqual(['a', 'b']);
    expect(ids({ result: 'win', color: 'white' })).toEqual(['a', 'c']);
  });
});

describe('lostEndgamePlies (D-086)', () => {
  // White has a rook less, in an endgame and with every other piece still on the board.
  const ENDGAME = '4k3/5ppp/8/8/8/8/r4PPP/6K1 w - - 0 1';
  const EVEN = '4k3/r4ppp/8/8/8/8/R4PPP/6K1 w - - 0 1';
  const OPENING = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN1 w - - 0 1';

  it('uses the engine score when there is one', () => {
    const lost = (cp: number, color: 'white' | 'black') =>
      [...lostEndgamePlies([EVEN], color, [{ cp }])].length;
    expect(lost(-400, 'white')).toBe(1);
    expect(lost(-400, 'black')).toBe(0);
    expect(lost(400, 'black')).toBe(1);
    expect(lost(-150, 'white')).toBe(0);
    expect([...lostEndgamePlies([EVEN], 'white', [{ mate: -5 }])]).toEqual([0]);
  });

  it('counts material when the game is not analyzed or already over', () => {
    expect([...lostEndgamePlies([ENDGAME, EVEN], 'white')]).toEqual([0]);
    expect([...lostEndgamePlies([ENDGAME], 'black')]).toEqual([]);
    expect([...lostEndgamePlies([ENDGAME], 'white', [{ mate: 0 }])]).toEqual([0]);
  });

  it('keeps lost positions before the endgame: that is a trap worth seeing', () => {
    expect([...lostEndgamePlies([OPENING], 'white', [{ cp: -900 }])]).toEqual([]);
  });

  it('leaves the lost games out of a pattern, and a pattern out when too few remain', () => {
    const lostPlies = new Set([0]);
    const g = (id: string, lost: boolean): DejaVuGame => ({
      id,
      color: 'white',
      result: 'loss',
      fens: [EVEN],
      ...(lost ? { lostPlies } : {}),
    });
    const opts = { minPly: 0, minGames: 3 };
    const four = [g('a', false), g('b', false), g('c', false), g('d', true)];
    expect(repeatedStructures(four, [], opts)[0]!.gameIds).toEqual(['a', 'b', 'c']);
    expect(repeatedPositions(four.slice(1), [], opts)).toEqual([]);
  });
});
