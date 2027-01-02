import { describe, expect, it } from 'vitest';
import type { DejaVuGame } from '../src/deja-vu';
import { pliesFromPgn, type GameResult } from '../src/game';
import {
  byCost,
  byWork,
  DRILL_ROUNDS,
  drillRound,
  findSpots,
  findStructures,
  isEarlyTrifle,
  mergeLines,
  spotPhase,
  moveDrops,
  sameMove,
  spotNews,
  visitsSince,
  SPOT_DEFAULTS,
  spotGroup,
  type DrillState,
  type Spot,
  type SpotOptions,
} from '../src/spots';
import { boardSquares, moveTestKey, squaresApart } from '../src/same-mistake';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * An analyzed game with a level position everywhere, except that the moves in `slips`
 * (ply -> win chance lost) each make things worse and the opponent then gives it back.
 */
function game(
  id: number,
  pgn: string,
  slips: Record<number, number> | null = {},
  extra: Partial<DejaVuGame> = {},
): DejaVuGame {
  const plies = pliesFromPgn(pgn);
  const g: DejaVuGame = {
    id: `g${id}`,
    color: 'white',
    result: 'loss' as GameResult,
    playedAt: id * 1000,
    fens: plies.map((p) => p.fenBefore),
    sans: plies.map((p) => p.san),
    ...extra,
  };
  if (slips) {
    const win = Array.from({ length: plies.length + 1 }, () => 50);
    for (const [ply, drop] of Object.entries(slips)) win[Number(ply) + 1] = 50 - drop;
    g.analyzed = true;
    g.win = win;
    g.best ??= plies.map(() => 'd2d4');
  } else g.win = null;
  g.drops = moveDrops(g);
  return g;
}

// White reaches the same Italian Game position and slips on move 6 (ply 10).
const LINE = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6';
const wrong = (id: number, drop = 20) => game(id, `${LINE} 6. Ng5 O-O 7. O-O h6 *`, { 10: drop });
const right = (id: number) => game(id, `${LINE} 6. O-O O-O 7. Re1 a6 *`);
const opts = { minGames: 3, minPly: 10 };

describe('sameMove', () => {
  const at = (pgn: string) => pliesFromPgn(pgn).at(-1)!.fenAfter;
  it('compares piece, target, disambiguation, castling and promotion', () => {
    expect(sameMove(START, 'e4', 'e2e4')).toBe(true);
    expect(sameMove(START, 'e4', 'e2e3')).toBe(false);
    expect(sameMove(START, 'Nf3', 'g1f3')).toBe(true);
    expect(sameMove(START, 'Nc3', 'g1f3')).toBe(false);
    const castle = at('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 *');
    expect(sameMove(castle, 'O-O', 'e1g1')).toBe(true);
    expect(sameMove(castle, 'O-O-O', 'e1g1')).toBe(false);
    expect(sameMove(castle, 'Kf1', 'e1g1')).toBe(false);
    const knights = at('1. Nf3 e5 2. d4 e4 *');
    expect(sameMove(knights, 'Nbd2', 'b1d2')).toBe(true);
    expect(sameMove(knights, 'Nbd2', 'f3d2')).toBe(false);
    const pawn = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1';
    expect(sameMove(pawn, 'a8=Q+', 'a7a8q')).toBe(true);
    expect(sameMove(pawn, 'a8=N', 'a7a8q')).toBe(false);
  });

  it('agrees with chess.js on every move of a game', () => {
    for (const p of pliesFromPgn(`${LINE} 6. Nbd2 a6 7. O-O O-O 8. Bb3 Ba7 9. h3 h6 *`)) {
      expect(sameMove(p.fenBefore, p.san, p.uci)).toBe(true);
    }
  });
});

describe('moveDrops', () => {
  it("gives the player's losses only, and nothing without an analysis", () => {
    const drops = wrong(1).drops!;
    expect(drops[10]).toBe(20);
    expect(drops[8]).toBe(0);
    expect(drops[11]).toBeNull();
    expect(game(1, LINE + ' *', null).drops!.every((d) => d === null)).toBe(true);
  });

  it("does not count the engine's own move, or a slower win", () => {
    const g = wrong(1);
    const best = [...g.best!];
    best[10] = 'f3g5';
    expect(moveDrops({ ...g, best })[10]).toBe(0);
    const win = [...g.win!];
    win[10] = 97;
    win[11] = 80;
    expect(moveDrops({ ...g, win })[10]).toBe(0);
    win[11] = 60;
    expect(moveDrops({ ...g, win })[10]).toBe(37);
  });
});

describe('findSpots', () => {
  it('adds up what a habit costs and shows the moves and the better one', () => {
    const spots = findSpots([wrong(1), wrong(2, 30), right(3)], opts);
    const top = spots[0]!;
    expect(top.cost).toBe(0.5);
    expect(top).toMatchObject({ games: 3, analyzed: 3, slips: 2, ply: 10, bestUci: 'd2d4' });
    expect(top.habit).toMatchObject({ san: 'Ng5', games: 2, slips: 2, avgDrop: 25 });
    expect(top.moves.map((m) => m.san)).toEqual(['Ng5', 'O-O']);
    expect(top.moves[1]).toMatchObject({ avgDrop: 0, slips: 0 });
  });

  it('names the mistake that comes back, not one expensive accident (D-529)', () => {
    const accident = game(3, `${LINE} 6. Nxe5 dxe5 7. O-O h6 *`, { 10: 45 });
    const [spot] = findSpots([wrong(1, 15), wrong(2, 12), accident], opts);
    expect(spot).toMatchObject({ slips: 3, cost: 0.72, habit: { san: 'Ng5', slips: 2 } });
    // The arrow and the reason are about that move too, and about its costliest game.
    expect(spot!.positions[0]!.worst).toMatchObject({ san: 'Ng5', drop: 15 });
  });

  it('lists only positions with the player to move, and early ones only if they cost', () => {
    const spots = findSpots([right(1), right(2), right(3)], opts);
    expect(spots.every((s) => s.exampleFen.split(' ')[1] === 'w' && s.ply >= 10)).toBe(true);
    const early = [1, 2, 3].map((i) => game(i, `${LINE} *`, { 2: 15 }));
    expect(findSpots(early, opts).map((s) => s.ply)).toEqual([2]);
  });

  it('leaves lost endgames out and says so little about games without analysis', () => {
    const lost = { ...right(3), lostPlies: new Set([10]) };
    expect(findSpots([right(1), right(2), lost], opts).some((s) => s.ply === 10)).toBe(false);
    const raw = [1, 2, 3].map((i) => game(i, `${LINE} 6. O-O *`, null));
    expect(findSpots(raw, opts)[0]).toMatchObject({ status: 'unknown', cost: 0, analyzed: 0 });
  });

  it('lists a mistake made twice in two games, unless only common positions are asked for', () => {
    const at = (games: DejaVuGame[], options: SpotOptions) =>
      findSpots(games, options).find((s) => s.ply === 10);
    expect(at([wrong(1), wrong(2)], SPOT_DEFAULTS)).toMatchObject({ games: 2, slips: 2 });
    expect(at([wrong(1), right(2)], SPOT_DEFAULTS)).toBeUndefined();
    expect(at([wrong(1), wrong(2)], { ...SPOT_DEFAULTS, wrongTwice: false })).toBeUndefined();
  });

  it('follows the status from open to fixed, by date and not by input order', () => {
    const status = (...list: DejaVuGame[]) =>
      findSpots(list, { minGames: 1, minPly: 10 }).find((s) => s.ply === 10)!.status;
    expect(status(right(1), right(2))).toBe('solid');
    expect(status(right(1), wrong(2))).toBe('open');
    expect(status(wrong(2), right(1))).toBe('open');
    expect(status(wrong(1), right(2))).toBe('improving');
    expect(status(wrong(1), right(2), right(3), right(4))).toBe('fixed');
    expect(status(wrong(1), right(2), right(3), right(4), wrong(5))).toBe('open');
  });

  it('puts fixed spots after the ones that still cost points', () => {
    const fixed = findSpots([wrong(1, 45), right(2), right(3), right(4)], opts)[0]!;
    const open = findSpots([right(1), right(2), wrong(3, 12)], opts)[0]!;
    expect([fixed, open].sort(byCost)[0]).toBe(fixed);
    expect([fixed, open].sort(byWork)[0]).toBe(open);
  });
});

describe('what the page shows, and in which order (D-657, D-658)', () => {
  // The same slip at move 3 (ply 4), in a position every game reaches.
  const early = (id: number, drop: number) =>
    game(id, '1. e4 e5 2. Nf3 Nc6 3. a3 d6 4. a4 h6 *', { 4: drop });
  const spotOf = (games: DejaVuGame[], ply: number) =>
    findSpots(games, opts).find((s) => s.ply === ply)!;

  it('calls a small slip in the first 5 moves a trifle, and no other one', () => {
    expect(
      isEarlyTrifle(
        spotOf(
          [1, 2, 3].map((n) => early(n, 12)),
          4,
        ),
      ),
    ).toBe(true);
    expect(
      isEarlyTrifle(
        spotOf(
          [1, 2, 3].map((n) => early(n, 20)),
          4,
        ),
      ),
    ).toBe(false);
    expect(
      isEarlyTrifle(
        spotOf(
          [1, 2, 3].map((n) => wrong(n, 12)),
          10,
        ),
      ),
    ).toBe(false);
  });

  it('keeps a small slip that the player really loses games with', () => {
    const five = [1, 2, 3, 4, 5].map((n) => early(n, 12));
    expect(isEarlyTrifle(spotOf(five, 4))).toBe(false);
    const won = five.map((g, i) => (i < 2 ? { ...g, result: 'win' as const } : g));
    expect(isEarlyTrifle(spotOf(won, 4))).toBe(true);
  });

  it('puts the worst mistake first, not the most common one', () => {
    const common = Array.from({ length: 9 }, (_, n) => early(n, 21));
    const spots = findSpots([...common, wrong(20, 45), wrong(21, 45)], {
      ...opts,
      wrongTwice: true,
    });
    expect([...spots].sort(byCost)[0]!.ply).toBe(4);
    expect([...spots].sort(byWork)[0]!.ply).toBe(10);
  });

  it('counts a mistake less the more games came after it, but never nothing', () => {
    const old = [wrong(1, 40), wrong(2, 40), right(3)];
    const after = (n: number) =>
      spotOf([...old, ...Array.from({ length: n }, (_, i) => game(100 + i, '1. d4 d5 *'))], 10)
        .weight;
    // The last slip is one game back, so 199 more make 200.
    expect(after(199) / after(0)).toBeCloseTo(0.5, 1);
    expect(after(2000) / after(0)).toBeCloseTo(0.25, 2);
  });

  it('counts half what scores as well as the better move, from 20 games each', () => {
    const play = (n: number, better: GameResult) => {
      const ends = { 'Ng5 O-O 7. O-O h6': 'draw', 'O-O O-O 7. Re1 a6': better } as const;
      return Object.entries(ends).flatMap(([end, result], k) =>
        Array.from({ length: n }, (_, i) => {
          const pgn = `${LINE} 6. ${end} *`;
          const best = pliesFromPgn(pgn).map(() => 'e1g1');
          return game(k * 100 + i, pgn, k ? {} : { 10: 24 }, { result, best });
        }),
      );
    };
    const weight = (n: number, better: GameResult) => spotOf(play(n, better), 10).weight;
    expect(weight(20, 'loss') / weight(20, 'win')).toBeCloseTo(0.5, 5);
    expect(weight(19, 'loss') / weight(19, 'win')).toBeCloseTo(1, 5);
  });
});

describe('mergeLines', () => {
  it('shows one entry per line, led by its costliest position', () => {
    const games = [1, 2, 3].map((i) =>
      game(i, `${LINE} 6. Ng5 O-O 7. O-O h6 8. Nf3 a6 *`, { 10: 20, 14: 12 }),
    );
    const spots = findSpots(games, opts);
    expect(spots.length).toBeGreaterThan(2);
    const lines = mergeLines(spots);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.lead.ply).toBe(10);
    expect(lines[0]!.also.map((s) => s.ply)).toEqual([14]);
    expect(lines[0]!.positions).toBe(spots.length);
  });

  it('keeps a branch with few of the games, and the other color, apart', () => {
    const main = [1, 2, 3, 4, 5, 6, 7].map((i) => wrong(i));
    const branch = [8, 9, 10].map((i) => game(i, `${LINE} 6. h3 h6 7. a3 a6 *`, { 12: 25 }));
    const lines = mergeLines(findSpots([...main, ...branch], opts));
    expect(lines.map((l) => l.lead.ply)).toEqual([10, 12]);
    const black = [11, 12, 13].map((i) =>
      game(i, `${LINE} 6. Ng5 O-O 7. O-O h6 *`, {}, { color: 'black' }),
    );
    const colors = mergeLines(findSpots([...main, ...black], opts)).map((l) => l.lead.color);
    expect(new Set(colors)).toEqual(new Set(['white', 'black']));
  });
});

describe('findStructures', () => {
  it('counts every slip made with the same pawns on the board', () => {
    const games = [1, 2, 3].map((i) =>
      game(i, `${LINE} 6. Ng5 O-O 7. O-O Re8 *`, { 10: 20, 12: 10 }),
    );
    const top = findStructures(games, opts)[0]!;
    expect(top).toMatchObject({ games: 3, slips: 6, cost: 0.9, analyzed: 3 });
    expect(top.worst).toHaveLength(3);
    expect(top.worst[0]).toMatchObject({ ply: 10, san: 'Ng5', drop: 20 });
  });
});

describe('game phases (D-160)', () => {
  const FULL = 'rnbqkbnr/pp3ppp/8/3p4/3P4/8/PP3PPP/RNBQKBNR w KQkq - 0 1';
  const ENDING = '4k3/pp3ppp/8/3p4/3P4/8/PP3PPP/R3K3 w - - 0 1';
  /** The same pawns in all three phases, with a slip in the middlegame and in the endgame. */
  const long = (id: string): DejaVuGame => {
    const fens = [...Array.from({ length: 30 }, () => FULL), ENDING, ENDING];
    const drops: (number | null)[] = fens.map(() => 0);
    drops[24] = 20;
    drops[30] = 40;
    const sans = fens.map((_, ply) => (ply < 10 ? '' : 'Kd2'));
    return { id, color: 'white', result: 'win', fens, sans, drops, analyzed: true };
  };
  const games = ['a', 'b', 'c'].map(long);

  it('counts a pawn structure in each phase with only the slips made there', () => {
    const of = (phase?: 'opening' | 'middlegame' | 'endgame') =>
      findStructures(games, opts, phase).map((s) => [s.ply, s.slips, s.cost]);
    expect(of()).toEqual([[10, 6, 1.8]]);
    expect(of('opening')).toEqual([[10, 0, 0]]);
    expect(of('middlegame')).toEqual([[24, 3, 0.6]]);
    expect(of('endgame')).toEqual([[30, 3, 1.2]]);
    // The board shows a position from the chosen phase.
    expect(findStructures(games, opts, 'endgame')[0]!.exampleFen).toBe(ENDING);
  });

  it('puts a position in the phase where it was first reached', () => {
    const phases = findSpots(games, opts).map(spotPhase);
    expect(phases.sort()).toEqual(['endgame', 'opening']);
  });
});

describe('spotNews', () => {
  const news = (list: DejaVuGame[], ...ids: string[]) =>
    spotNews(findSpots(list, { minGames: 2, minPly: 10 }), new Set(ids)).map((n) => n.verdict);

  it('tells a fix from the same mistake and from another one', () => {
    expect(news([wrong(1), right(2)], 'g2')).toEqual(['right']);
    expect(news([wrong(1), wrong(2)], 'g2')).toEqual(['again']);
    const other = game(2, `${LINE} 6. h4 O-O *`, { 10: 20 });
    expect(news([wrong(1), other], 'g2')).toEqual(['other']);
  });

  it('needs an earlier slip from before the new games', () => {
    expect(news([right(1), wrong(2)], 'g2')).toEqual([]);
    expect(news([wrong(1), wrong(2)], 'g1', 'g2')).toEqual([]);
    // An older game imported later says nothing about whether it was fixed.
    expect(news([right(1), wrong(2)], 'g1')).toEqual([]);
  });
});

describe('the drill', () => {
  it('is done after one right round, or one for each position (D-640)', () => {
    expect(drillRound(undefined, true, 1, 5)).toMatchObject({ clean: 1, doneAt: 5 });
    let s: DrillState | undefined;
    // A miss takes nothing away.
    for (const clean of [true, false, true]) s = drillRound(s, clean, DRILL_ROUNDS, 1);
    expect(s).toMatchObject({ clean: 2, rounds: 3, firstAt: 1, doneAt: null });
    s = drillRound(s, true, DRILL_ROUNDS, 9);
    expect(s).toMatchObject({ clean: DRILL_ROUNDS, doneAt: 9 });
    // Doing it again starts from zero but keeps the date.
    expect(drillRound(s, true, DRILL_ROUNDS, 20)).toMatchObject({
      clean: 1,
      firstAt: 1,
      doneAt: 9,
    });
    // A drill saved before the first round was kept (D-253).
    expect(drillRound({ clean: 0, rounds: 1, lastAt: 5, doneAt: null }, true, 1, 7).firstAt).toBe(
      5,
    );
  });

  it('counts the games after a drill', () => {
    const spot = findSpots([wrong(1), right(2), wrong(3), right(4)], opts)[0]!;
    expect(visitsSince(spot, 2000)).toEqual({ games: 2, right: 1 });
  });
});

describe('the same mistake in nearly the same position (D-230)', () => {
  // 6. Ng5 goes wrong with the pawn on a6, on h6, or with neither. Never the same position.
  const base = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3';
  const near = (id: number, black: [string, string], white = '6. Ng5', slip = true) =>
    game(
      id,
      `${base} ${black[0]} 5. d3 ${black[1]} ${white} d5 7. exd5 Na5 *`,
      slip ? { 10: 20 } : {},
    );
  const slips = [near(1, ['Nf6', 'd6']), near(2, ['Nf6', 'a6']), near(3, ['Nf6', 'Qe7'])];

  it('makes one spot of it, with every position where it went wrong', () => {
    const [spot, ...rest] = findSpots(slips, opts);
    expect(rest).toEqual([]);
    expect(spot).toMatchObject({ games: 3, slips: 3, cost: 0.6, status: 'open' });
    expect(spot!.habit?.san).toBe('Ng5');
    expect(spot!.positions).toHaveLength(3);
    expect(spot!.key).toBe(spot!.positions[0]!.key);
  });

  it('counts another move as right only where the usual one would be wrong (D-241)', () => {
    const games = [...slips, near(4, ['Nf6', 'Rb8'], '6. O-O', false)];
    const test = { fen: games[3]!.fens[10]!, uci: 'f3g5', color: 'white', win: 50 };
    const [open] = findSpots(games, opts);
    expect(open).toMatchObject({ games: 3, slips: 3, streak: 0, status: 'open' });
    expect(open!.untested).toEqual([test]);

    // The mistake was not possible in that game, so it doesn't count at all (D-521).
    const [fine] = findSpots(games, opts, new Map([[moveTestKey(test), false]]));
    expect(fine).toMatchObject({ games: 3, streak: 0, status: 'open', untested: [] });

    const [spot] = findSpots(games, opts, new Map([[moveTestKey(test), true]]));
    expect(spot).toMatchObject({ games: 4, slips: 3, streak: 1, status: 'improving' });
    // It went right there, so there is nothing to drill.
    expect(spot!.positions).toHaveLength(3);
  });

  it('does not count the same move as right where it is fine', () => {
    const [spot] = findSpots([...slips, near(4, ['Nf6', 'Rb8'], '6. Ng5', false)], opts);
    expect(spot).toMatchObject({ games: 3, slips: 3, streak: 0, status: 'open' });
    expect(spotNews([spot!], new Set(['g4']))).toEqual([]);
    expect(visitsSince(spot!, 3500)).toEqual({ games: 0, right: 0 });
  });

  it('keeps other moves, other colors and far positions apart', () => {
    const other = near(2, ['Nf6', 'a6'], '6. Bg5');
    expect(findSpots([slips[0]!, other], { ...opts, minGames: 2 })).toEqual([]);
    const black = { ...slips[1]!, color: 'black' as const };
    expect(findSpots([slips[0]!, black], { ...opts, minGames: 2 })).toEqual([]);
    const far = game(5, '1. Nf3 d5 2. g3 c5 3. Bg2 Nc6 4. O-O e5 5. d3 h6 6. Ng5 hxg5 *', {
      10: 20,
    });
    expect(findSpots([slips[0]!, far], { ...opts, minGames: 2 })).toEqual([]);
  });

  it('groups boards further apart only when the engine answers both the same way (D-241)', () => {
    const far = near(2, ['a6', 'h6']);
    const pair = [near(1, ['Nf6', 'd6']), far];
    const two = { ...opts, minGames: 2 };
    const [a, b] = pair.map((g) => boardSquares(g.fens[10]!));
    expect(squaresApart(a!, b!, 64)).toBe(8);
    const answers = (...uci: string[]) =>
      pair.map((g, i) => ({ ...g, best: g.best!.map((b, ply) => (ply === 11 ? uci[i]! : b)) }));
    expect(findSpots(answers('d8g5', 'h6g5'), two)).toEqual([]);
    expect(findSpots(answers('d8g5', 'd8g5'), two)).toHaveLength(1);
  });

  it('wants the same answer or the same better move for the same mistake (D-529)', () => {
    const pair = [near(1, ['Nf6', 'd6']), near(2, ['Nf6', 'a6'])];
    const engine = (better: string[], answers: string[]) =>
      pair.map((g, i) => ({
        ...g,
        best: g.best!.map((b, ply) => (ply === 10 ? better[i]! : ply === 11 ? answers[i]! : b)),
      }));
    const found = (better: string[], answers: string[]) =>
      findSpots(engine(better, answers), { ...opts, minGames: 2 }).length;
    expect(found(['e1g1', 'e1g1'], ['h7h6', 'd7d5'])).toBe(1);
    expect(found(['e1g1', 'd1b3'], ['h7h6', 'h7h6'])).toBe(1);
    expect(found(['e1g1', 'd1b3'], ['h7h6', 'd7d5'])).toBe(0);
  });

  it('puts what goes wrong in a position into one entry (D-529)', () => {
    // 2. Nf3 against the Scandinavian three times. 2. Nh3 once there, and once after 1... e5.
    const scandinavian = (id: number, move: string) =>
      game(id, `1. e4 d5 2. ${move} dxe4 3. Ng5 Nf6 *`, { 2: 14 });
    const games = [
      scandinavian(1, 'Nf3'),
      scandinavian(2, 'Nf3'),
      scandinavian(3, 'Nf3'),
      scandinavian(4, 'Nh3'),
      game(5, '1. e4 e5 2. Nh3 d5 *', { 2: 14 }),
    ];
    const spots = findSpots(games, SPOT_DEFAULTS);
    expect(spots).toHaveLength(1);
    expect(spots[0]).toMatchObject({ games: 4, slips: 4, cost: 0.56, habit: { san: 'Nf3' } });

    // Also when the rare mistake is made in two positions that are really close.
    const later = [
      ...[1, 2, 3].map((n) => near(n, ['Nf6', 'd6'], '6. O-O')),
      near(4, ['Nf6', 'd6']),
      near(5, ['Nf6', 'a6']),
      near(6, ['Nf6', 'a6']),
    ];
    const both = findSpots(later, SPOT_DEFAULTS).filter((s) => s.slips);
    expect(both.map((s) => [s.habit!.san, s.games, s.slips])).toEqual([
      ['O-O', 4, 4],
      ['Ng5', 2, 2],
    ]);
  });

  it('knows a move by its squares, not by its notation (D-242)', () => {
    // The knight from b1 goes to d2: "Nbd2" with the other knight on f3, "Nd2" without.
    const both = game(1, '1. d4 d5 2. Nf3 Nf6 3. e3 e6 4. Nbd2 c5 *', { 6: 20 });
    const alone = game(2, '1. d4 d5 2. e3 Nf6 3. Be2 e6 4. Nd2 c5 *', { 6: 20 });
    const other = game(3, '1. d4 d5 2. Nf3 Nf6 3. e3 e6 4. Nfd2 c5 *', { 6: 20 });
    const [spot, ...rest] = findSpots([both, alone, other], { ...opts, minGames: 2 }).filter(
      (s) => s.positions.length > 1,
    );
    expect(rest).toEqual([]);
    // Counted together under one name. The other knight's move is another slip there.
    expect(spot!.habit).toMatchObject({ san: 'Nd2', slips: 2 });
    expect(spot!.moves.map((m) => m.san)).toEqual(['Nd2', 'Nfd2']);
  });

  it('reads castling and promotions', () => {
    const castled = [near(1, ['Nf6', 'd6'], '6. O-O'), near(2, ['Nf6', 'a6'], '6. O-O')];
    expect(findSpots(castled, { ...opts, minGames: 2 })[0]!.habit!.san).toBe('O-O');
    const promote = (id: number, king: string) => ({
      ...game(id, '1. e4 e5 *'),
      fens: [`8/P7/8/8/8/8/8/${king} w - - 0 1`, `Q7/8/8/8/8/8/8/${king} b - - 0 1`],
      sans: ['a8=Q+', 'Kg7'],
      win: [90, 60, 60],
      drops: [30, null],
    });
    const [spot] = findSpots([promote(1, '4K2k'), promote(2, '3K3k')], { ...opts, minGames: 2 });
    expect(spot!.habit).toMatchObject({ san: 'a8=Q', slips: 2 });
  });

  it('replaces the exact spot it contains, so no slip is counted twice', () => {
    const again = { ...near(4, ['Nf6', 'd6']), id: 'g4' };
    const spots = findSpots([...slips, again], { ...opts, minGames: 2 });
    expect(spots.reduce((s, x) => s + x.cost, 0)).toBeCloseTo(0.8);
  });

  it('says in the news that a mistake came back in a slightly different position', () => {
    const news = spotNews(findSpots(slips, { ...opts, minGames: 2 }), new Set(['g3']));
    expect(news.map((n) => n.verdict)).toEqual(['again']);
  });

  it('measures how far apart two boards are', () => {
    const after = (moves: string) => boardSquares(pliesFromPgn(`${moves} *`).at(-1)!.fenAfter);
    expect(boardSquares(START)).toHaveLength(64);
    const italian = after('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5');
    expect(squaresApart(italian, italian, 0)).toBe(0);
    expect(squaresApart(italian, after('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6'), 4)).toBe(4);
    expect(squaresApart(italian, after('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6'), 3)).toBeNull();
    // Four squares as well, but half of the two games so far is different (D-529).
    expect(squaresApart(after('1. e4 d5'), after('1. e4 e5'), 8)).toBeNull();
  });
});

describe('spotGroup (D-231)', () => {
  it('puts repeated mistakes first, and keeps what nobody has checked apart (D-520)', () => {
    const group = (status: Spot['status'], slips: number) => spotGroup({ status, slips });
    expect(group('open', 2)).toBe('repeated');
    expect(group('improving', 1)).toBe('once');
    expect(group('fixed', 3)).toBe('fixed');
    expect(group('solid', 0)).toBe('fine');
    expect(group('unknown', 0)).toBe('unknown');
  });
});
