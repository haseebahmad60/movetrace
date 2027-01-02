import { describe, expect, it } from 'vitest';
import type { Mistake } from '../src/mistakes';
import type { Motif } from '../src/motifs';
import { sameKind } from '../src/same-kind';

const games = [1, 2, 3, 4].map((n) => ({ id: `g${n}`, playedAt: n }));

/** Move 9 of White is ply 16. */
const mistake = (game: number, ply: number, motifs: Motif[], drop = 30) =>
  ({ gameId: `g${game}`, ply, motifs, drop }) as Mistake;

describe('sameKind (D-659)', () => {
  it('groups a tactic from three games, newest first', () => {
    const [group, ...rest] = sameKind(
      [
        mistake(1, 20, ['fork'], 20),
        mistake(3, 40, ['fork', 'pin'], 40),
        mistake(2, 16, ['fork'], 30),
        mistake(3, 30, ['fork'], 30),
        mistake(1, 50, ['pin']),
      ],
      games,
    );
    // The pin is from two games only.
    expect(rest).toEqual([]);
    expect(group).toMatchObject({ motif: 'fork', games: 3, count: 4, averageLoss: 30 });
    expect(group!.newest.map((m) => [m.gameId, m.ply])).toEqual([
      ['g3', 30],
      ['g3', 40],
      ['g2', 16],
      ['g1', 20],
    ]);
  });

  it('leaves out the first 8 moves and games that were not asked for', () => {
    const late = [1, 2, 3].map((n) => mistake(n, 16, ['pin']));
    expect(sameKind(late, games)).toHaveLength(1);
    expect(sameKind([...late.slice(1), mistake(1, 15, ['pin'])], games)).toEqual([]);
    expect(sameKind(late, games.slice(1))).toEqual([]);
  });

  it('puts the tactic from most games first', () => {
    const list = [
      ...[1, 2, 3].map((n) => mistake(n, 20, ['pin'], 60)),
      ...[1, 2, 3, 4].map((n) => mistake(n, 30, ['fork'], 20)),
    ];
    expect(sameKind(list, games).map((g) => g.motif)).toEqual(['fork', 'pin']);
  });
});
