import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import {
  bookExit,
  buildExplorer,
  explorerMoves,
  INSIGHT_PLIES,
  openingExit,
  openingLeaks,
  openingLines,
  openingNameAt,
  positionKey,
  repertoire,
  sansToText,
  START_KEY,
  winChanceAt,
  type OpeningGame,
} from '../src';

let n = 0;
/** A game from its moves. `win` is the player's win chance before each ply. */
function game(moves: string, p: Partial<OpeningGame> = {}): OpeningGame {
  const chess = new Chess();
  const sans = moves.split(' ');
  const keys = sans.map((san) => {
    const key = positionKey(chess.fen());
    chess.move(san);
    return key;
  });
  return {
    id: `g${++n}`,
    color: 'white',
    result: 'win',
    timeClass: 'rapid',
    playedAt: n,
    opponent: 'x',
    playerRating: 1200,
    opponentRating: 1200,
    opening: null,
    sans,
    keys,
    analyzed: !!p.win,
    win: null,
    best: null,
    ...p,
  };
}
const times = <T>(k: number, make: () => T) => Array.from({ length: k }, make);

describe('explorer index', () => {
  it('has the same start key as positionKey', () => {
    expect(START_KEY).toBe(positionKey(new Chess().fen()));
  });

  it('counts transpositions as one position', () => {
    const games = [game('d4 Nf6 c4 e6'), game('c4 Nf6 d4 g6', { result: 'loss' })];
    const key = positionKey('rnbqkb1r/pppppppp/5n2/8/2PP4/8/PP2PPPP/RNBQKBNR b KQkq - 0 2');
    const moves = explorerMoves(buildExplorer(games, 'white'), key, 'white');
    expect(moves.map((m) => [m.san, m.scorePct, m.yours])).toEqual([
      ['g6', 0, false],
      ['e6', 100, false],
    ]);
  });

  it('keeps the colors apart and counts a repeated position once per game', () => {
    const games = [game('Nf3 Nf6 Ng1 Ng8 e4 e5'), game('e4 e5', { color: 'black' })];
    const moves = explorerMoves(buildExplorer(games, 'white'), START_KEY, 'white');
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ san: 'Nf3', games: 1, yours: true });
  });
});

describe('winChanceAt', () => {
  it('is from the player side, also for a finished mate', () => {
    expect(winChanceAt({ cp: 0 }, 3, 'black')).toBe(50);
    expect(winChanceAt({ cp: 300 }, 0, 'white')).toBeGreaterThan(70);
    expect(winChanceAt({ cp: 300 }, 0, 'black')).toBeLessThan(30);
    // Ply 4: White is to move and mated.
    expect(winChanceAt({ mate: 0 }, 4, 'black')).toBe(100);
    expect(winChanceAt({ mate: 0 }, 4, 'white')).toBe(0);
  });
});

describe('openingLeaks', () => {
  const bad = (after = 38, best = 'g1f3') =>
    game('e4 e5 f3 d5', {
      win: [52, 52, 52, after, after],
      best: ['e2e4', 'e7e5', best, 'd7d5', null],
    });

  it('finds a repeated costly move with the better one', () => {
    const games = [bad(), bad(), bad(40), game('e4 e5 Nf3 Nc6')];
    const [leak, ...rest] = openingLeaks(buildExplorer(games, 'white'), 'white');
    expect(rest).toEqual([]);
    expect(leak).toMatchObject({
      san: 'f3',
      bestSan: 'Nf3',
      times: 3,
      line: ['e4', 'e5'],
      gameId: games[2]!.id,
      ply: 2,
      lastSan: 'Nf3',
    });
    expect(leak!.avgDrop).toBeCloseTo(13.3, 1);
  });

  it('ignores a single game, a small loss, unanalyzed games and the engine move itself', () => {
    const leaks = (games: OpeningGame[]) => openingLeaks(buildExplorer(games, 'white'), 'white');
    expect(leaks([bad()])).toEqual([]);
    expect(leaks([bad(49), bad(49)])).toEqual([]);
    expect(leaks([game('e4 e5 f3 d5'), game('e4 e5 f3 d5')])).toEqual([]);
    expect(leaks([bad(38, 'f2f3'), bad(38, 'f2f3')])).toEqual([]);
  });

  it("does not blame the player for the opponent's moves", () => {
    const g = () => game('e4 e5 Nf3 f6', { win: [52, 52, 52, 40, 80], best: [] });
    const found = openingLeaks(buildExplorer([g(), g()], 'white'), 'white');
    expect(found.map((l) => l.san)).toEqual(['Nf3']);
  });
});

describe('openingLines', () => {
  const games = [
    ...times(10, () => game('e4 e5 Nf3', { result: 'win' })),
    ...times(8, () => game('e4 c5 Nf3 d6 d4', { result: 'loss' })),
  ];
  const index = buildExplorer(games, 'white');

  it('names the shortest line for the same games and compares with the usual score', () => {
    const weak = openingLines(index, 'white', 'weak');
    expect(weak).toHaveLength(1);
    expect(weak[0]).toMatchObject({ line: ['e4', 'c5'], games: 8, scorePct: 0, usualPct: 56 });
    expect(openingLines(index, 'white', 'strong')[0]!.line).toEqual(['e4', 'e5']);
  });

  it('says nothing when there are few games or no real difference', () => {
    expect(openingLines(buildExplorer(games.slice(0, 7), 'white'), 'white', 'weak')).toEqual([]);
    const even = times(12, () => game('e4 e5 Nf3', { result: n % 2 ? 'win' : 'loss' }));
    expect(openingLines(buildExplorer(even, 'white'), 'white', 'weak')).toEqual([]);
  });
});

describe('repertoire', () => {
  it('lists your first moves as White and your answers to each first move as Black', () => {
    const white = [game('e4 e5'), game('e4 c5'), game('d4 d5')];
    expect(repertoire(buildExplorer(white, 'white'), 'white')).toMatchObject([
      { against: null, games: 3, moves: [{ san: 'e4', games: 2 }, { san: 'd4' }] },
    ]);
    const black = [
      game('e4 c5', { color: 'black' }),
      game('e4 e5', { color: 'black' }),
      game('e4 c5', { color: 'black' }),
      game('d4 d5', { color: 'black' }),
    ];
    expect(repertoire(buildExplorer(black, 'black'), 'black')).toMatchObject([
      { against: 'e4', games: 3, moves: [{ san: 'c5', games: 2 }, { san: 'e5' }] },
      { against: 'd4', games: 1, moves: [{ san: 'd5' }] },
    ]);
    expect(repertoire(buildExplorer([], 'white'), 'white')).toEqual([]);
  });
});

describe('openingExit', () => {
  const at12 = (w: number, result: 'win' | 'loss') =>
    game('e4 e5', { win: Array<number>(INSIGHT_PLIES + 1).fill(w), result });

  it('tells a bad opening from points lost later', () => {
    expect(openingExit(times(5, () => at12(35, 'loss')))).toMatchObject({ verdict: 'opening' });
    const later = [...times(4, () => at12(60, 'loss')), at12(60, 'win')];
    expect(openingExit(later)).toEqual({ games: 5, winPct: 60, scorePct: 20, verdict: 'later' });
    expect(openingExit(times(5, () => at12(60, 'win')))).toMatchObject({ verdict: 'good' });
  });

  it('needs five analyzed games that got that far', () => {
    expect(openingExit([...times(4, () => at12(60, 'win')), game('e4 e5')])).toBeNull();
  });
});

describe('named positions', () => {
  const after = (moves: string) => {
    const chess = new Chess();
    for (const m of moves.split(' ')) chess.move(m);
    return positionKey(chess.fen());
  };
  const book = {
    [after('e4')]: "B00 King's Pawn Game",
    [after('e4 e5 Nf3 Nc6 Bc4')]: 'C50 Italian Game',
  };

  it('names a position by the last known one before it', () => {
    expect(openingNameAt(book, [START_KEY, after('e4'), after('e4 e5')])).toBe("King's Pawn Game");
    expect(openingNameAt(book, [START_KEY])).toBeNull();
  });

  it('finds the move that leaves the named lines, over a gap in the names, and who played it', () => {
    const g = game('e4 e5 Nf3 Nc6 Bc4 h6 d4');
    expect(bookExit([g], book)).toEqual({ games: 1, medianMove: 3, youFirstPct: 0 });
    expect(bookExit([{ ...g, color: 'black' }], book)!.youFirstPct).toBe(100);
    expect(bookExit([game('a3 a6')], book)).toBeNull();
  });
});

it('writes a line with move numbers', () => {
  expect(sansToText(['e4', 'e5', 'Nf3'])).toBe('1. e4 e5 2. Nf3');
});
