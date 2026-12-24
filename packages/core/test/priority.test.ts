import { describe, expect, it } from 'vitest';
import type { Insight } from '../src/insights';
import { carryOver, MIN_CARRY_OVER, pickPriority } from '../src/priority';
import type { Spot, SpotVisit } from '../src/spots';
import { WEEK_MS, weekSummary } from '../src/week';

/** A spot from its win-chance drops, oldest first: game `<name><i>` played at `i`. */
function spot(name: string, drops: (number | null)[], over: Partial<Spot> = {}): Spot {
  const visits = drops.map((drop, i): SpotVisit => ({
    gameId: `${name}${i}`,
    key: `white|${name}`,
    fen: '',
    ply: 12,
    playedAt: i,
    result: 'loss',
    san: 'g6',
    drop,
    win: 50,
    best: null,
    reply: null,
  }));
  return {
    key: `white|${name}`,
    color: 'white',
    status: 'open',
    slips: drops.filter((d) => d !== null && d >= 10).length,
    cost: 0,
    games: visits.length,
    ply: 12,
    visits,
    habit: null,
    ...over,
  } as Spot;
}
const insight = (extraCost: number) => ({ id: 'motif:fork', extraCost }) as unknown as Insight;
const ids = (s: Spot) => s.visits.map((v) => v.gameId).reverse();

describe('pickPriority (D-251)', () => {
  const s = spot('a', [40, 40, 0, 40]);
  const all = [...ids(s), ...Array.from({ length: 16 }, (_, i) => `x${i}`)];

  it('picks what costs the most, in the same points', () => {
    // 1.2 points lost in 20 games.
    expect(pickPriority([], [s], all)).toMatchObject({ kind: 'repeat', cost: 1.2, slips: 3 });
    expect(pickPriority([insight(1)], [s], all)?.kind).toBe('repeat');
    expect(pickPriority([insight(2)], [s], all)).toMatchObject({ kind: 'weakness', cost: 2 });
  });

  it('has no answer when nothing stands out', () => {
    expect(pickPriority([], [], [])).toBeNull();
    expect(pickPriority([], [{ ...s, status: 'fixed' }], all)).toBeNull();
    expect(pickPriority([], [spot('b', [40, 0])], all)).toBeNull();
  });

  it('has no answer when the biggest cost would read as 0.0 points (D-410)', () => {
    const many = (n: number) => [...ids(s), ...Array.from({ length: n }, (_, i) => `x${i}`)];
    const small = spot('a', [12, 12]);
    // 0.24 points in 200 games is 0.02 in 20.
    expect(pickPriority([], [small], many(196))).toBeNull();
    expect(pickPriority([insight(0.04)], [small], many(196))).toBeNull();
    expect(pickPriority([insight(0.05)], [small], many(196))?.kind).toBe('weakness');
    // The same mistake in fewer games is worth it.
    expect(pickPriority([], [small], many(16))).toMatchObject({ kind: 'repeat', cost: 0.24 });
  });

  it('leaves out drilled mistakes and ones from long ago', () => {
    expect(pickPriority([], [s], all, () => true)).toBeNull();
    expect(
      pickPriority(
        [],
        [s],
        Array.from({ length: 300 }, (_, i) => `n${i}`),
      ),
    ).toBeNull();
  });
});

describe('carryOver (D-253)', () => {
  it('splits the returns after the first slip by whether it was practiced before', () => {
    const r = carryOver([spot('a', [0, 40, 40, 0, 0]), spot('b', [40, 40, 0])], (s) =>
      s.key === 'white|a' ? 2 : null,
    );
    // a: the visit before the slip and the slip itself don't count; one return went wrong
    // before the practice, two went right after it. b: never practiced.
    expect(r.after).toEqual({ games: 2, right: 2 });
    expect(r.without).toEqual({ games: 3, right: 1 });
    expect(r.verdict).toBeNull();
  });

  it('counts one move once, and skips games without an analysis or a real test', () => {
    const a = spot('a', [40, 0, null]);
    a.visits.push({ ...a.visits[1]!, gameId: 'n', playedAt: 9, neutral: true });
    expect(carryOver([a, { ...a, key: 'near' }], () => null).without).toEqual({
      games: 1,
      right: 1,
    });
  });

  it('gives a verdict when the difference is clear', () => {
    const n = MIN_CARRY_OVER + 5;
    const practiced = Array.from({ length: n }, (_, i) => spot(`p${i}-`, [40, 0]));
    const left = Array.from({ length: n }, (_, i) => spot(`l${i}-`, [40, i % 3 ? 40 : 0]));
    const at = (s: Spot) => (s.key.startsWith('white|p') ? 0 : null);
    expect(carryOver([...practiced, ...left], at).verdict).toBe('better');
  });
});

describe('weekSummary (D-252)', () => {
  const now = 100 * WEEK_MS;
  const game = (id: string, ago: number, result: 'win' | 'loss' = 'win') => ({
    id,
    playedAt: now - ago * WEEK_MS,
    result,
    analyzed: true,
  });
  const s = spot('a', [40, 40, 0]);
  s.visits.forEach((v, i) => (v.playedAt = now - [3, 0.5, 0.2][i]! * WEEK_MS));

  it('counts the last seven days and the seven before', () => {
    const r = weekSummary({
      games: [game('a0', 3), game('a1', 0.5, 'loss'), game('a2', 0.2), game('z', 1.5)],
      attempts: [
        { attemptedAt: now - 1, solved: true },
        { attemptedAt: now - 2, solved: false },
        { attemptedAt: now - 1.5 * WEEK_MS, solved: true },
        { attemptedAt: now + 5, solved: true },
      ],
      spots: [s],
      now,
    });
    expect(r).toMatchObject({
      games: 2,
      record: { win: 1, draw: 0, loss: 1 },
      analyzed: 2,
      tried: 2,
      solved: 1,
      before: { games: 1, solved: 1 },
    });
    // The newest visit speaks for the position.
    expect(r.right).toHaveLength(1);
    expect(r.wrong).toHaveLength(0);
  });

  it('is all zeros for an empty week', () => {
    const r = weekSummary({ games: [game('a0', 3)], attempts: [], spots: [s], now });
    expect(r).toMatchObject({ games: 0, tried: 0, right: [], wrong: [] });
  });
});
