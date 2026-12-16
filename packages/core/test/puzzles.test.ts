import { describe, expect, it } from 'vitest';
import { winPercent } from '../src/eval';
import {
  DEJA_VU_BOOST,
  groupedByGame,
  sampleWeighted,
  keepsResult,
  markDejaVu,
  outcomeOf,
  puzzleLength,
  shuffledOrder,
  type Puzzle,
} from '../src/puzzles';
import { seededRng } from '../src/random';

function puzzles(
  games: number,
  perGame: number,
): Pick<Puzzle, 'id' | 'gameId' | 'weight' | 'ply'>[] {
  const out = [];
  for (let g = 0; g < games; g++) {
    for (let i = 0; i < perGame; i++) {
      out.push({
        id: `g${g}:${i}`,
        gameId: `g${g}`,
        weight: 20 + ((g * 7 + i * 3) % 30),
        ply: i * 2,
      });
    }
  }
  return out;
}

function minGapBetweenSameGame(order: { gameId: string }[]): number {
  let min = Infinity;
  const last = new Map<string, number>();
  order.forEach((p, i) => {
    const prev = last.get(p.gameId);
    if (prev !== undefined) min = Math.min(min, i - prev);
    last.set(p.gameId, i);
  });
  return min;
}

describe('shuffledOrder', () => {
  it('keeps every puzzle exactly once', () => {
    const list = puzzles(15, 3);
    const order = shuffledOrder(list, seededRng(1));
    expect(order).toHaveLength(list.length);
    expect(new Set(order.map((p) => p.id)).size).toBe(list.length);
  });

  it('puts more than 10 puzzles between two from the same game when possible', () => {
    // 15 games x 3 puzzles: there are always enough other games to keep the gap.
    for (const seed of [1, 2, 3, 4, 5]) {
      const order = shuffledOrder(puzzles(15, 3), seededRng(seed));
      expect(minGapBetweenSameGame(order)).toBeGreaterThan(10);
    }
  });

  it('keeps the gap with uneven games (1 to 4 puzzles each) over many seeds', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const rng = seededRng(seed * 101);
      const list = [];
      for (let g = 0; g < 40; g++) {
        const n = 1 + Math.floor(rng() * 4);
        for (let i = 0; i < n; i++) {
          list.push({ id: `g${g}:${i}`, gameId: `g${g}`, weight: 20 + rng() * 40, ply: i });
        }
      }
      expect(minGapBetweenSameGame(shuffledOrder(list, seededRng(seed)))).toBeGreaterThan(10);
    }
  });

  it('spreads puzzles as far apart as it can when there are too few games', () => {
    // 3 games x 4 puzzles: the best possible gap is 3.
    const order = shuffledOrder(puzzles(3, 4), seededRng(7));
    expect(minGapBetweenSameGame(order)).toBe(3);
  });

  it('is repeatable with the same seed', () => {
    const a = shuffledOrder(puzzles(12, 2), seededRng(42)).map((p) => p.id);
    const b = shuffledOrder(puzzles(12, 2), seededRng(42)).map((p) => p.id);
    expect(a).toEqual(b);
  });

  it('tends to show heavier puzzles first', () => {
    const list = [
      { id: 'heavy', gameId: 'a', weight: 90, ply: 0 },
      { id: 'light', gameId: 'b', weight: 10, ply: 0 },
    ];
    let heavyFirst = 0;
    for (let seed = 0; seed < 200; seed++) {
      if (shuffledOrder(list, seededRng(seed))[0]!.id === 'heavy') heavyFirst++;
    }
    expect(heavyFirst).toBeGreaterThan(150);
  });
});

describe('groupedByGame', () => {
  it('keeps games together, worst game first, in move order', () => {
    const list = [
      { id: 'a2', gameId: 'a', weight: 20, ply: 30 },
      { id: 'b1', gameId: 'b', weight: 50, ply: 10 },
      { id: 'a1', gameId: 'a', weight: 20, ply: 12 },
      { id: 'b2', gameId: 'b', weight: 40, ply: 40 },
    ];
    expect(groupedByGame(list).map((p) => p.id)).toEqual(['b1', 'b2', 'a1', 'a2']);
  });
});

describe('outcomeOf', () => {
  it('buckets by win chance for the given side', () => {
    expect(outcomeOf({ cp: 400 }, 'white')).toBe('win');
    expect(outcomeOf({ cp: 400 }, 'black')).toBe('loss');
    expect(outcomeOf({ cp: 30 }, 'white')).toBe('draw');
    expect(outcomeOf({ mate: -3 }, 'black')).toBe('win');
  });
});

describe('keepsResult', () => {
  // ply 0 = White to move in the puzzle.
  it('accepts another move that still wins', () => {
    expect(keepsResult(0, winPercent(600), { cp: 450 })).toBe(true);
    expect(keepsResult(0, 100, { mate: 4 })).toBe(true);
  });

  it('rejects a move that turns a win into a draw', () => {
    expect(keepsResult(0, winPercent(500), { cp: 40 })).toBe(false);
  });

  it('rejects a move that stays in the same bucket but is itself a mistake', () => {
    // Draw bucket both times (50% -> about 31%), but a 19+ point drop... use a 20+ drop.
    expect(keepsResult(0, winPercent(40), { cp: -200 })).toBe(false);
  });

  it('accepts an equal alternative in a level position', () => {
    expect(keepsResult(0, winPercent(20), { cp: 0 })).toBe(true);
  });

  it('accepts any checkmate', () => {
    expect(keepsResult(0, 100, { mate: 0 })).toBe(true);
  });

  it('works for Black', () => {
    expect(keepsResult(1, winPercent(500), { cp: -350 })).toBe(true);
    expect(keepsResult(1, winPercent(500), { cp: 0 })).toBe(false);
  });
});

describe('puzzleLength', () => {
  it('asks for 3 moves in a clearly winning position', () => {
    expect(puzzleLength(85)).toBe(3);
    expect(puzzleLength(99)).toBe(3);
  });

  it('asks for 2 moves in a good position', () => {
    expect(puzzleLength(70)).toBe(2);
    expect(puzzleLength(84.9)).toBe(2);
  });

  it('asks for 1 move otherwise', () => {
    expect(puzzleLength(69.9)).toBe(1);
    expect(puzzleLength(50)).toBe(1);
  });
});

describe('markDejaVu', () => {
  const list = [
    { id: 'a', weight: 30, dejaVu: false },
    { id: 'b', weight: 25, dejaVu: false },
  ];

  it('boosts and labels only the repeated ones', () => {
    const out = markDejaVu(list, (id) => id === 'b');
    expect(out[0]).toEqual({ id: 'a', weight: 30, dejaVu: false });
    expect(out[1]).toEqual({ id: 'b', weight: 25 * DEJA_VU_BOOST, dejaVu: true });
  });

  it('does not change the input', () => {
    markDejaVu(list, () => true);
    expect(list[0]!.weight).toBe(30);
  });
});

describe('shuffledOrder at scale', () => {
  it('orders a 300-puzzle session from many games in well under a second', () => {
    const many = Array.from({ length: 300 }, (_, i) => ({
      gameId: `g${i % 150}`,
      weight: 1 + (i % 7),
    }));
    let seed = 1;
    const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const start = performance.now();
    const out = shuffledOrder(many, rng);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(out).toHaveLength(300);
    for (let i = 1; i < out.length; i++) {
      const recent = out.slice(Math.max(0, i - 10), i).map((p) => p.gameId);
      expect(recent).not.toContain(out[i]!.gameId);
    }
  });
});

describe('sampleWeighted', () => {
  const items = Array.from({ length: 1000 }, (_, i) => ({ id: i, weight: i < 10 ? 1000 : 1 }));
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  it('returns everything when there are fewer items than asked for', () => {
    expect(sampleWeighted(items.slice(0, 5), 10, rng)).toHaveLength(5);
  });

  it('returns n distinct items, favoring heavy ones', () => {
    const out = sampleWeighted(items, 50, rng);
    expect(out).toHaveLength(50);
    expect(new Set(out.map((p) => p.id)).size).toBe(50);
    expect(out.filter((p) => p.id < 10).length).toBeGreaterThanOrEqual(8);
  });
});
