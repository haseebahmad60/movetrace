import { describe, expect, it } from 'vitest';
import { winPercent } from '../src/eval';
import {
  REVIEW_EVERY,
  DEJA_VU_BOOST,
  groupedByGame,
  mixReviewsAndNew,
  freshness,
  sampleWeighted,
  keepsResult,
  markDejaVu,
  outcomeOf,
  continueLine,
  stepBaseline,
  shuffledOrder,
  type Puzzle,
  closeAnswer,
  goodAnswer,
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
    expect(keepsResult('white', winPercent(600), { cp: 450 })).toBe(true);
    expect(keepsResult('white', 100, { mate: 4 })).toBe(true);
  });

  it('rejects a move that turns a win into a draw', () => {
    expect(keepsResult('white', winPercent(500), { cp: 40 })).toBe(false);
  });

  it('rejects a move that stays in the same bucket but is itself a mistake', () => {
    // Draw bucket both times (50% -> about 31%), but a 19+ point drop... use a 20+ drop.
    expect(keepsResult('white', winPercent(40), { cp: -200 })).toBe(false);
  });

  it('accepts an equal alternative in a level position', () => {
    expect(keepsResult('white', winPercent(20), { cp: 0 })).toBe(true);
  });

  it('accepts any checkmate', () => {
    expect(keepsResult('white', 100, { mate: 0 })).toBe(true);
  });

  it('works for Black', () => {
    expect(keepsResult('black', winPercent(500), { cp: -350 })).toBe(true);
    expect(keepsResult('black', winPercent(500), { cp: 0 })).toBe(false);
  });
});

describe('multi-move puzzles judge each step against its own baseline (D-057)', () => {
  // Step 1 of a conversion puzzle: White is clearly better (86% with the best move).
  const firstBaseline = 86;

  it('step baselines come from the eval of the position the player faces, for the mover', () => {
    expect(stepBaseline({ cp: 900 }, 'white')).toBeCloseTo(winPercent(900));
    expect(stepBaseline({ cp: 900 }, 'black')).toBeCloseTo(winPercent(-900));
    expect(stepBaseline({ mate: 2 }, 'white')).toBeCloseTo(winPercent(1000));
    expect(stepBaseline({ mate: -3 }, 'white')).toBeCloseTo(winPercent(-1000));
  });

  it('rejects a move that throws away most of a bigger lead at a later step', () => {
    // After the engine's reply White is at +9 (99%). A move to +2.5 (about 71%) is a real
    // mistake here, though it would pass against the first position's 86%.
    const step2 = stepBaseline({ cp: 900 }, 'white');
    const alternative = { cp: 250 };
    expect(keepsResult('white', firstBaseline, alternative)).toBe(true); // the old, wrong check
    expect(keepsResult('white', step2, alternative)).toBe(false);
  });

  it('accepts a good alternative when the position got harder after the reply', () => {
    // The reply found counterplay: the best move now only keeps +1.0 (about 59%).
    // A move to +0.8 keeps the result; against the first 86% it would be failed.
    const step2 = stepBaseline({ cp: 100 }, 'white');
    const alternative = { cp: 80 };
    expect(keepsResult('white', firstBaseline, alternative)).toBe(false); // the old, wrong check
    expect(keepsResult('white', step2, alternative)).toBe(true);
  });

  it('still rejects a genuinely losing move at a later step', () => {
    const step2 = stepBaseline({ cp: 100 }, 'white');
    expect(keepsResult('white', step2, { cp: -300 })).toBe(false);
  });

  it('accepts an alternative that keeps a forced win at a later step', () => {
    const step3 = stepBaseline({ mate: 3 }, 'white');
    expect(keepsResult('white', step3, { cp: 1500 })).toBe(true);
    expect(keepsResult('white', step3, { cp: 200 })).toBe(false);
  });

  it('judges Black against its own baseline', () => {
    const step2 = stepBaseline({ cp: -700 }, 'black');
    expect(keepsResult('black', step2, { cp: -650 })).toBe(true);
    expect(keepsResult('black', step2, { cp: -150 })).toBe(false);
  });
});

describe('continueLine', () => {
  it('stops once every move of the puzzle is made', () => {
    expect(continueLine({ cp: 50 }, 'white', 2, 2)).toBeNull();
    expect(continueLine({ cp: 50 }, 'white', 1, 2)).toEqual({ expectedWin: winPercent(50) });
  });

  it('stops a conversion early once the position is plainly won', () => {
    expect(continueLine({ cp: 650 }, 'white', 2, 5)).toBeNull();
    expect(continueLine({ cp: -650 }, 'black', 2, 5)).toBeNull();
    expect(continueLine({ cp: 400 }, 'white', 2, 5)).not.toBeNull();
  });

  it('keeps going through a forced mate, however big the lead', () => {
    // Before D-057 the check read `mate === null`, never true, so mates ended after one move.
    const mating = { expectedWin: winPercent(1000) };
    expect(continueLine({ mate: 2 }, 'white', 1, 3)).toEqual(mating);
    expect(continueLine({ mate: -2 }, 'black', 1, 3)).toEqual(mating);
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
    const start = Date.now();
    const out = shuffledOrder(many, rng);
    expect(Date.now() - start).toBeLessThan(1000);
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

describe('freshness (D-526)', () => {
  const ids = Array.from({ length: 300 }, (_, i) => `g${i}`);
  const m = (gameId: string, positionKey = gameId) => ({ gameId, positionKey });

  it('counts half as much for every 100 games played since', () => {
    const fade = freshness([m('g0'), m('g100'), m('g200')], ids);
    expect([fade('g0'), fade('g100'), fade('g200')]).toEqual([1, 0.5, 0.25]);
  });

  it('takes the last game in which the position went wrong', () => {
    const fade = freshness([m('g250', 'p'), m('g100', 'p'), m('g200', 'p')], ids);
    expect(fade('p')).toBe(0.5);
  });

  it('treats a game that is not here as older than all of them', () => {
    const fade = freshness([m('gone')], ids);
    expect(fade('gone')).toBe(0.125);
    // Without any game nothing is older than the rest.
    expect(freshness([m('gone')], [])('gone')).toBe(1);
  });

  it('picks by it, also far below a weight of 1', () => {
    let seed = 11;
    const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const items = [0.02, 0.02, 0.0001, 0.0001].map((weight, i) => ({ gameId: `g${i}`, weight }));
    let heavy = 0;
    for (let n = 0; n < 100; n++) {
      if (sampleWeighted(items, 1, rng)[0]!.weight === 0.02) heavy++;
      if (shuffledOrder(items, rng)[0]!.weight === 0.02) heavy++;
    }
    expect(heavy).toBeGreaterThan(190);
    // Four equal ones each win about a quarter of the time, not the first one nearly always.
    const light = [0, 1, 2, 3].map((id) => ({ id, weight: 0.0001 }));
    const wins = Array.from({ length: 200 }, () => sampleWeighted(light, 1, rng)[0]!.id);
    expect(wins.filter((id) => id === 0).length).toBeLessThan(80);
  });
});

describe('mixReviewsAndNew (D-081, D-220)', () => {
  const list = (kind: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `${kind}${i}`, gameId: `${kind}-game${i}` }));
  const kinds = (out: { id: string }[]) => out.map((p) => p.id[0]).join('');

  it('mostly gives new puzzles, with a review in every third place', () => {
    const out = mixReviewsAndNew(list('r', 6), list('n', 500));
    expect(REVIEW_EVERY).toBe(3);
    expect(kinds(out.slice(0, 10))).toBe('nnrnnrnnrn');
    expect(out).toHaveLength(506);
  });

  it('goes on with one list when the other is empty', () => {
    expect(kinds(mixReviewsAndNew(list('r', 5), []))).toBe('rrrrr');
    expect(kinds(mixReviewsAndNew([], list('n', 5)))).toBe('nnnnn');
    expect(mixReviewsAndNew([], [])).toEqual([]);
  });

  it('keeps two puzzles of one game apart, across both lists', () => {
    const reviews = [{ id: 'r0', gameId: 'a' }, { id: 'r1', gameId: 'a' }, ...list('r', 12)];
    const fresh = [{ id: 'n0', gameId: 'a' }, ...list('n', 12)];
    const at = mixReviewsAndNew(reviews, fresh).flatMap((p, i) => (p.gameId === 'a' ? [i] : []));
    expect(at).toHaveLength(3);
    expect(at[1]! - at[0]!).toBeGreaterThan(10);
    expect(at[2]! - at[1]!).toBeGreaterThan(10);
  });

  it('still returns every puzzle once when they all come from one game', () => {
    const one = (k: string, n: number) => list(k, n).map((p) => ({ ...p, gameId: 'g' }));
    const out = mixReviewsAndNew(one('r', 5), one('n', 5));
    expect(new Set(out.map((p) => p.id)).size).toBe(10);
  });
});

describe('closeAnswer (D-244)', () => {
  it('calls no move a miss that loses under 15 points, even when it changes the result', () => {
    // From 33% (a draw) to about 21% (a loss).
    expect(keepsResult('white', 33, { cp: -360 })).toBe(false);
    expect(closeAnswer('white', 33, { cp: -360 })).toBe(true);
    // To about 16%: 17 points.
    expect(closeAnswer('white', 33, { cp: -450 })).toBe(false);
    // Still winning after 17 points: it keeps the result.
    expect(closeAnswer('white', 97, { cp: 376 })).toBe(true);
  });
});

describe('goodAnswer (D-094)', () => {
  it('accepts a loss smaller than an inaccuracy and nothing worse', () => {
    // 50% before. White is to move on even plies.
    expect(goodAnswer('white', 50, { cp: -50 })).toBe(true);
    expect(goodAnswer('white', 50, { cp: -150 })).toBe(false);
    expect(goodAnswer('black', 50, { cp: 150 })).toBe(false);
    expect(goodAnswer('black', 50, { mate: 0 })).toBe(true);
  });
});
