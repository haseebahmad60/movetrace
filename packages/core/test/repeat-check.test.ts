import { describe, expect, it } from 'vitest';
import type { DejaVuGame } from '../src/deja-vu';
import { pliesFromPgn } from '../src/game';
import { positionKey } from '../src/position-key';
import { openRepeats } from '../src/repeat-check';
import { findSpots, findStructures, moveDrops } from '../src/spots';

/** A game nobody has analyzed, with the scores of some positions (key -> White's win chance). */
function game(
  id: string,
  moves: string,
  scores: Record<string, number> = {},
  extra: Partial<DejaVuGame> = {},
): DejaVuGame {
  const plies = pliesFromPgn(`${moves} *`);
  const fens = plies.map((p) => p.fenBefore);
  const win = [...fens.map((fen) => scores[positionKey(fen)] ?? null), null];
  const g: DejaVuGame = {
    id,
    color: 'white',
    result: 'win',
    playedAt: Number(id),
    fens,
    sans: plies.map((p) => p.san),
    win,
    best: fens.map(() => null),
    ...extra,
  };
  g.drops = moveDrops(g);
  return g;
}

/** The position after these moves. */
const after = (moves: string) => {
  const plies = pliesFromPgn(`${moves} *`);
  return positionKey(plies.length ? plies.at(-1)!.fenAfter : pliesFromPgn('1. e4 *')[0]!.fenBefore);
};

describe('openRepeats (D-520)', () => {
  const a = game('1', '1. e4 e5 2. Nf3 Nc6 3. Bc4');
  const b = game('2', '1. e4 e5 2. Nf3 d6 3. d4');
  const c = game('3', '1. e4 c5 2. c3 d5');

  it('asks for the positions of two or more games and for what the moves led to', () => {
    const { keys, games } = openRepeats([a, b, c]);
    // The start is in three games, the position after 1. e4 e5 in two.
    expect(keys).toEqual([after(''), after('1. e4'), after('1. e4 e5'), after('1. e4 e5 2. Nf3')]);
    expect([...games].sort()).toEqual(['1', '2', '3']);
    expect(openRepeats([a])).toEqual({ keys: [], games: new Set() });
  });

  it('asks for the most reached position first', () => {
    const others = ['4', '5'].map((id) => game(id, '1. d4 d5 2. c4 e6 3. Nc3'));
    const black = [a, b].map((g) => ({ ...g, color: 'black' as const }));
    expect(openRepeats([...black, ...others, game('6', '1. d4 d5 2. Nf3 Nf6')]).keys[0]).toBe(
      after(''),
    );
  });

  it('leaves out what is scored already', () => {
    const scores = { [after('')]: 52, [after('1. e4')]: 52, [after('1. e4 e5')]: 52 };
    const { keys, games } = openRepeats(
      ['1', '2', '3'].map((id, i) =>
        game(id, ['1. e4 e5 2. Nf3 Nc6', '1. e4 e5 2. Nf3 d6', '1. e4 c5 2. c3'][i]!, scores),
      ),
    );
    expect(keys).toEqual([after('1. e4 e5 2. Nf3')]);
    expect([...games]).toEqual(['1', '2']);
  });

  it('needs nothing for the last move of a game, and nothing for an analyzed one', () => {
    const short = ['1', '2'].map((id) => game(id, '1. e4'));
    expect(openRepeats(short).keys).toEqual([]);
    const full = ['1', '2'].map((id) => {
      const g = game(id, '1. e4 e5 2. Nf3 Nc6', {}, { analyzed: true });
      const win = g.fens.map(() => 50);
      return { ...g, win, drops: moveDrops({ ...g, win: [...win, 50] }) };
    });
    expect(openRepeats(full).keys).toEqual([]);
  });
});

describe('Deja vu from the scores of the repeated positions only', () => {
  const line = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 6. Ng5';
  const scores = { [after(line.replace(' 6. Ng5', ''))]: 55, [after(line)]: 30 };
  const games = [`${line} O-O 7. O-O h6`, `${line} d5 7. exd5 Na5`, `${line} h6 7. Nf3 a6`].map(
    (moves, i) => game(String(i + 1), moves, scores),
  );

  it('finds the repeated mistake in games that are not analyzed', () => {
    const [spot] = findSpots(games, { minGames: 3, minPly: 10 });
    expect(spot).toMatchObject({ ply: 10, games: 3, analyzed: 3, slips: 3, status: 'open' });
    expect(spot!.habit!.san).toBe('Ng5');
  });

  it('does not count those mistakes for pawn structures, which need every move', () => {
    for (const s of findStructures(games, { minGames: 3, minPly: 10 }))
      expect(s).toMatchObject({ analyzed: 0, slips: 0, cost: 0 });
  });
});
