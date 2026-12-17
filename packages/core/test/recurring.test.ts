import { describe, expect, it } from 'vitest';
import { recurringWeaknesses } from '../src/recurring';
import type { Motif } from '../src/motifs';

const games = (n: number, start = 0) =>
  Array.from({ length: n }, (_, i) => ({ id: `g${start + i}`, playedAt: (start + i) * 1000 }));

const mistake = (
  gameId: string,
  ply: number,
  motifs: Motif[] = [],
  pos = `p-${gameId}-${ply}`,
) => ({
  gameId,
  ply,
  motifs,
  positionKey: pos,
  structureKey: `s-${gameId}-${ply}`,
});

describe('recurringWeaknesses', () => {
  // 40 games: g0..g19 are the previous window, g20..g39 the recent one.
  const all = games(40);

  it('splits the last games from the ones before and compares per game', () => {
    const ms = [
      ...all.slice(0, 20).map((g) => mistake(g.id, 10, ['fork'])),
      mistake('g25', 10, ['fork']),
    ];
    const r = recurringWeaknesses(all, ms, []);
    expect(r.recentGames).toBe(20);
    expect(r.previousGames).toBe(20);
    expect(r.since).toBe(20_000);
    const fork = r.motifs.find((m) => m.motif === 'fork')!;
    expect(fork).toMatchObject({ recentCount: 1, previousCount: 20, direction: 'fewer' });
    expect(fork.comparison.verdict).toBe('better');
    expect(fork.filter).toEqual({ motif: 'fork', recent: 20 });
  });

  it('says not enough games when a window is short', () => {
    const r = recurringWeaknesses(games(25), [mistake('g24', 3, ['fork'])], []);
    expect(r.previousGames).toBe(5);
    expect(r.motifs[0]!.comparison.verdict).toBe('not enough games');
  });

  it('counts practice before the recent games only, and puts practiced returns first', () => {
    const ms = [
      mistake('g2', 10, ['back_rank']),
      mistake('g30', 10, ['back_rank']),
      mistake('g31', 10, ['fork']),
      mistake('g32', 12, ['fork']),
    ];
    const attempts = [
      { puzzleId: 'g2:10', attemptedAt: 5_000 },
      { puzzleId: 'g2:10', attemptedAt: 6_000 },
      { puzzleId: 'g2:10', attemptedAt: 50_000 }, // after the recent window began
    ];
    const r = recurringWeaknesses(all, ms, attempts);
    expect(r.motifs[0]).toMatchObject({ motif: 'back_rank', practicedBefore: 2, recentCount: 1 });
    expect(r.motifs[1]).toMatchObject({ motif: 'fork', practicedBefore: 0, recentCount: 2 });
  });

  it('finds a position that went wrong before and again recently', () => {
    const ms = [mistake('g3', 20, [], 'same'), mistake('g33', 20, [], 'same')];
    const r = recurringWeaknesses(all, ms, [{ puzzleId: 'g3:20', attemptedAt: 4_000 }]);
    expect(r.spots).toEqual([
      {
        kind: 'position',
        key: 'same',
        recent: 1,
        earlier: 1,
        practicedBefore: 1,
        example: 'g33:20',
      },
    ]);
  });

  it('needs two earlier errors before calling a pawn structure a repeat', () => {
    const s = (gameId: string) => ({ ...mistake(gameId, 5), structureKey: 'iqp' });
    expect(recurringWeaknesses(all, [s('g1'), s('g30')], []).spots).toEqual([]);
    const r = recurringWeaknesses(all, [s('g1'), s('g2'), s('g30')], []);
    expect(r.spots).toMatchObject([{ kind: 'structure', key: 'iqp', recent: 1, earlier: 2 }]);
  });

  it('ignores mistakes of games it was not given', () => {
    const r = recurringWeaknesses(games(3), [mistake('elsewhere', 1, ['fork'])], []);
    expect(r.motifs).toEqual([]);
  });
});
