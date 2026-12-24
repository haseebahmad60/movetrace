import { describe, expect, it } from 'vitest';
import {
  compare,
  firstRange,
  improvementReport,
  mainDepth,
  windowFor,
  type GameStat,
} from '../src/trends';

let n = 0;
function game(over: Partial<GameStat>): GameStat {
  n++;
  return {
    id: `g${n}`,
    playedAt: n * 1000,
    timeClass: 'rapid',
    color: 'white',
    result: 'win',
    accuracy: 80,
    depth: 14,
    blunders: 0,
    errors: 1,
    motifs: [],
    opening: 'Italian Game',
    ...over,
  };
}

describe('compare', () => {
  it('needs enough values in both groups', () => {
    expect(compare([1, 2, 3], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], true).verdict).toBe(
      'not enough games',
    );
  });

  it('calls a big, consistent difference better or worse', () => {
    const recent = [82, 84, 83, 85, 81, 84, 83, 82, 85, 84];
    const previous = [70, 72, 71, 69, 73, 70, 72, 71, 70, 72];
    expect(compare(recent, previous, true).verdict).toBe('better');
    expect(compare(recent, previous, false).verdict).toBe('worse');
  });

  it('a small difference inside the noise is no clear change', () => {
    const recent = [60, 90, 70, 85, 65, 95, 75, 80, 70, 88];
    const previous = [62, 88, 68, 84, 66, 92, 74, 78, 72, 85];
    const c = compare(recent, previous, true);
    expect(c.verdict).toBe('no clear change');
    expect(c.recent).toBe(77.8);
    expect(c.previous).toBe(76.9);
    // Three standard errors: two such groups hardly ever differ by more by chance.
    expect(c.swing).toBe(14.6);
  });
});

describe('improvementReport', () => {
  it('compares the last 20 games with the 20 before, one time control at a time', () => {
    const older = Array.from({ length: 20 }, (_, i) =>
      game({ accuracy: 70 + (i % 3), blunders: 2 }),
    );
    const newer = Array.from({ length: 20 }, (_, i) =>
      game({ accuracy: 82 + (i % 3), blunders: i % 5 === 0 ? 1 : 0 }),
    );
    const blitz = Array.from({ length: 5 }, () => game({ timeClass: 'blitz', accuracy: 40 }));
    const r = improvementReport([...older, ...newer, ...blitz], 'rapid');
    expect(r).toMatchObject({ games: 40, window: 20 });
    expect(r.accuracy).toMatchObject({ verdict: 'better', recentN: 20, previousN: 20 });
    expect(r.blundersPerGame.verdict).toBe('better');
    expect(r.blundersPerGame).toMatchObject({ recent: 0.2, previous: 2 });
  });

  it('uses two halves with fewer than 40 games, and compares nothing below 20', () => {
    const list = (n: number) => Array.from({ length: n }, () => game({}));
    const half = improvementReport(list(27), 'rapid');
    expect(half.window).toBe(13);
    expect(half.accuracy).toMatchObject({ recentN: 13, previousN: 13 });
    const few = improvementReport(list(19), 'rapid');
    expect(few.window).toBe(0);
    // The averages still use every game there is.
    expect(few.accuracy).toMatchObject({ recent: 80, recentN: 19, previous: null });
    expect(few.accuracy.verdict).toBe('not enough games');
  });

  it('takes a longer window only when both sides can fill it', () => {
    expect([windowFor(200, 50), windowFor(80, 50), windowFor(40), windowFor(19)]).toEqual([
      50, 40, 20, 0,
    ]);
    // All games: the newer half against the older one.
    expect([windowFor(801, null), windowFor(19, null)]).toEqual([400, 0]);
  });

  it('starts with the last 100 games, or the longest range there are games for', () => {
    expect([500, 101, 100, 21, 20, 3].map(firstRange)).toEqual([100, 100, 50, 20, null, null]);
  });

  it('gives every game and a moving average for the chart', () => {
    const list = Array.from({ length: 8 }, (_, i) => game({ accuracy: 70 + i, blunders: i % 2 }));
    const r = improvementReport([...list].reverse(), 'rapid');
    expect(r.rolling).toBe(5);
    expect(r.series.map((p) => p.accuracy)).toEqual([70, 71, 72, 73, 74, 75, 76, 77]);
    expect(r.series.map((p) => p.averageAccuracy)).toEqual([
      null,
      null,
      null,
      null,
      72,
      73,
      74,
      75,
    ]);
  });

  it('leaves out games analyzed at another depth', () => {
    const games = [
      ...Array.from({ length: 12 }, () => game({ depth: 14 })),
      ...Array.from({ length: 3 }, () => game({ depth: 18, accuracy: 99 })),
    ];
    const r = improvementReport(games, 'rapid');
    expect(r).toMatchObject({ depth: 14, games: 12, otherDepth: 3 });
    expect(r.accuracy.verdict).toBe('not enough games');
  });

  it('ignores unanalyzed games', () => {
    const r = improvementReport([game({ accuracy: null, depth: null })], 'rapid');
    expect(r.games).toBe(0);
    expect(r.series).toEqual([]);
  });
});

describe('helpers', () => {
  it('mainDepth is the depth of most games', () => {
    const games = [game({}), game({}), game({ depth: 12, timeClass: 'blitz' })];
    expect(mainDepth(games)).toBe(14);
  });
});
