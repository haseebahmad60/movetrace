import { describe, expect, it } from 'vitest';
import { winPercent } from '../src/eval';
import {
  REVIEW_EVERY,
  DEJA_VU_BOOST,
  groupedByGame,
  mixReviewsAndNew,
  gamesSince,
  keepsResult,
  markDejaVu,
  outcomeOf,
  continueLine,
  stepBaseline,
  newestFirst,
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

describe('newestFirst (D-653)', () => {
  /** g0 is the newest game, as in `puzzles`. */
  const since = (id: string) => Number(id.slice(1));

  it('starts with the newest games, each with its most expensive mistake', () => {
    const order = newestFirst(puzzles(200, 2), since);
    expect(order.slice(0, 11).map((p) => p.gameId)).toEqual(
      Array.from({ length: 11 }, (_, i) => `g${i}`),
    );
    // Then the newest game may come again, and not an older one.
    expect(order[11]!.gameId).toBe('g0');
    expect(order[0]!.weight).toBeGreaterThanOrEqual(order[11]!.weight);
  });

  it('keeps every puzzle exactly once, or stops at the limit', () => {
    const list = puzzles(15, 3);
    const order = newestFirst(list, since);
    expect(new Set(order.map((p) => p.id)).size).toBe(list.length);
    expect(order).toHaveLength(list.length);
    expect(newestFirst(list, since, 7)).toEqual(order.slice(0, 7));
  });

  it('puts 10 puzzles between two from the same game when possible', () => {
    expect(minGapBetweenSameGame(newestFirst(puzzles(15, 3), since))).toBeGreaterThan(10);
    for (let seed = 1; seed <= 30; seed++) {
      const rng = seededRng(seed * 101);
      const list = [];
      for (let g = 0; g < 40; g++)
        for (let i = 0, n = 1 + Math.floor(rng() * 4); i < n; i++)
          list.push({ id: `g${g}:${i}`, gameId: `g${g}`, weight: 20 + rng() * 40, ply: i });
      expect(minGapBetweenSameGame(newestFirst(list, since))).toBeGreaterThan(10);
    }
  });

  it('spreads puzzles as far apart as it can when there are too few games', () => {
    expect(minGapBetweenSameGame(newestFirst(puzzles(3, 4), since))).toBe(3);
  });

  it('is quick with thousands of games, and a game that is not here comes last', () => {
    const list = [{ id: 'x', gameId: 'gone', weight: 99, ply: 0 }, ...puzzles(5000, 2)];
    const age = gamesSince(Array.from({ length: 5000 }, (_, i) => `g${i}`));
    const start = Date.now();
    expect(newestFirst(list, age, 300).some((p) => p.id === 'x')).toBe(false);
    expect(Date.now() - start).toBeLessThan(1500);
    expect([age('g0'), age('g7'), age('gone')]).toEqual([0, 7, 5000]);
  });
});

describe('groupedByGame', () => {
  it('keeps games together, newest game first, in move order', () => {
    const list = [
      { id: 'a2', gameId: 'a', weight: 20, ply: 30 },
      { id: 'b1', gameId: 'b', weight: 50, ply: 10 },
      { id: 'a1', gameId: 'a', weight: 20, ply: 12 },
      { id: 'b2', gameId: 'b', weight: 40, ply: 40 },
    ];
    const since = gamesSince(['b', 'a']);
    expect(groupedByGame(list, since).map((p) => p.id)).toEqual(['b1', 'b2', 'a1', 'a2']);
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
