import { describe, expect, it } from 'vitest';
import type { DejaVuGame } from '../src/deja-vu';
import { pliesFromPgn } from '../src/game';
import { habitSpot, openingMistakes, spotAt } from '../src/opening-mistakes';
import { findSpots, moveDrops, SPOT_DEFAULTS, visitsByKey } from '../src/spots';

const E4_E5 = 'white|rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -';

/**
 * A game by White that is level until ply 2, where the move loses `loss` points. `best` is the
 * engine's move there.
 */
function game(id: number, moves: string, loss = 0, best = 'g1f3'): DejaVuGame {
  const plies = pliesFromPgn(`${moves} *`);
  const fens = plies.map((p) => p.fenBefore);
  const g: DejaVuGame = {
    id: `g${id}`,
    color: 'white',
    result: 'win',
    fens,
    structures: [],
    sans: plies.map((p) => p.san),
    playedAt: id * 1000,
    analyzed: true,
    win: fens.map((_, i) => (i > 2 ? 52 - loss : 52)),
    best: fens.map((_, i) => (i === 2 ? best : null)),
  };
  g.drops = moveDrops(g);
  return g;
}
const F3 = '1. e4 e5 2. f3 d5';
const NF3 = '1. e4 e5 2. Nf3 Nc6';

describe('openingMistakes (D-523)', () => {
  it('lists the mistakes of deja vu with the same numbers', () => {
    const games = [game(1, F3, 14), game(2, F3, 12), game(3, NF3)];
    const [top, ...rest] = openingMistakes(games);
    expect(rest).toEqual([]);
    expect(top).toMatchObject({ key: E4_E5, slips: 2, games: 3, cost: 0.26, bestUci: 'g1f3' });
    expect(top).toEqual(findSpots(games, SPOT_DEFAULTS).find((s) => s.key === E4_E5));
  });

  it('adds a move that loses a little every time', () => {
    const games = [1, 2, 3, 4].map((i) => game(i, F3, 6));
    const [habit] = openingMistakes(games);
    expect(habit).toMatchObject({ key: E4_E5, slips: 4, cost: 0.24, status: 'open' });
    expect(habit!.habit).toMatchObject({ san: 'f3', games: 4, slips: 4, avgDrop: 6 });
    expect(habit!.positions[0]!.worst?.san).toBe('f3');
    // Deja vu itself keeps to moves that lose 10 or more at once.
    expect(findSpots(games, SPOT_DEFAULTS).every((s) => s.slips === 0)).toBe(true);
  });

  it('leaves out one game, less than 5 points, the engine move, later moves and what is fixed', () => {
    const found = (...games: DejaVuGame[]) => openingMistakes(games).length;
    expect(found(game(1, F3, 6))).toBe(0);
    expect(found(game(1, F3, 4), game(2, F3, 4))).toBe(0);
    expect(found(game(1, F3, 6, 'f2f3'), game(2, F3, 6))).toBe(0);
    expect(found(game(1, F3, 6), game(2, F3, 6), game(3, NF3), game(4, NF3))).toBe(1);
    const fixed = [3, 4, 5].map((i) => game(i, NF3));
    expect(found(game(1, F3, 6), game(2, F3, 6), ...fixed)).toBe(0);
    expect(found(game(1, F3, 20), game(2, F3, 20), ...fixed)).toBe(0);
  });
});

describe('spotAt', () => {
  const habit = [game(1, F3, 6), game(2, F3, 6)];

  it('finds what a drill link names, in deja vu or as a habit', () => {
    const real = [game(1, F3, 14), game(2, F3, 12)];
    const spots = findSpots(real, SPOT_DEFAULTS);
    expect(spotAt(real, spots, E4_E5)).toBe(spots.find((s) => s.key === E4_E5));
    expect(spotAt(habit, findSpots(habit, SPOT_DEFAULTS), E4_E5)).toEqual(
      openingMistakes(habit)[0],
    );
    expect(spotAt(habit, [], 'white|gone')).toBeNull();
  });

  it('prefers the habit to a single slip in the same position, like the list does', () => {
    const games = [game(1, F3, 11), game(2, F3, 6), game(3, NF3)];
    const spots = findSpots(games, SPOT_DEFAULTS);
    expect(spots.find((s) => s.key === E4_E5)).toMatchObject({ slips: 1 });
    expect(spotAt(games, spots, E4_E5)).toMatchObject({ slips: 2, cost: 0.17 });
    expect(openingMistakes(games)).toEqual([spotAt(games, spots, E4_E5)]);
  });

  it('says nothing about a position without a habit', () => {
    const here = visitsByKey([game(1, NF3), game(2, NF3)]).get(E4_E5)!;
    expect(here.visits).toHaveLength(2);
    expect(habitSpot(here.color, here.visits)).toBeNull();
  });
});
