import { describe, expect, it } from 'vitest';
import { pliesFromPgn } from '../src/game';
import { findMistakes, type PositionAnalysis } from '../src/mistakes';

// Scholar's mate. Black's 3...Nf6?? walks into Qxf7#.
const plies = pliesFromPgn('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');

/** Fake engine output: every move is "best" except Black's 3...Nf6. */
const positions: PositionAnalysis[] = [
  ...plies.map((p) => ({ eval: { cp: 20 }, bestUci: p.uci })),
  { eval: { mate: 0 }, bestUci: null },
];
positions[5] = { eval: { cp: 20 }, bestUci: 'g7g6' };
positions[6] = { eval: { mate: 1 }, bestUci: 'h5f7' };

describe('findMistakes', () => {
  it('finds black’s blunder and fills in the details', () => {
    const found = findMistakes('g1', plies, positions, 'black');
    expect(found).toHaveLength(1);
    const m = found[0]!;
    expect(m).toMatchObject({
      gameId: 'g1',
      ply: 5,
      playedSan: 'Nf6',
      playedUci: 'g8f6',
      bestUci: 'g7g6',
      kind: 'blunder',
      phase: 'opening',
      clockSeconds: null,
    });
    expect(m.positionKey).toBe(m.fenBefore.split(' ').slice(0, 4).join(' '));
    expect(m.drop).toBeGreaterThan(30);
  });

  it('ignores the opponent’s moves', () => {
    expect(findMistakes('g1', plies, positions, 'white')).toEqual([]);
  });

  it('checks that there is one analysis per position', () => {
    expect(() => findMistakes('g1', plies, positions.slice(1), 'black')).toThrow();
  });
});
