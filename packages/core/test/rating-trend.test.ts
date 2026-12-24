import { describe, expect, it } from 'vitest';
import type { GameResult } from '../src/game';
import { seededRng } from '../src/random';
import {
  chanceAbove,
  ratingReport,
  usualSwing,
  type RatedGame,
  type RatingReport,
} from '../src/rating-trend';

const DAY = 86_400_000;
const rated = (i: number, rating: number, over: Partial<RatedGame> = {}): RatedGame => ({
  id: `g${i}`,
  account: 'tester',
  playedAt: i * DAY,
  timeClass: 'rapid',
  result: 'win',
  rating,
  opponent: `opponent${i}`,
  opponentRating: rating,
  ...over,
});

/**
 * Plays `strengths.length` games. The rating follows the results like on Chess.com, and the
 * strength is what decides the results. The opponents have the player's rating.
 */
function play(
  strengths: readonly number[],
  start: number,
  seed: number,
  stepAt = (_: number) => 16,
) {
  const random = seededRng(seed);
  let rating = start;
  return strengths.map((strength, i): RatedGame => {
    const opponentRating = Math.round(rating);
    const wins = 1 / (1 + 10 ** ((opponentRating - strength) / 400));
    const result: GameResult = random() < wins ? 'win' : 'loss';
    rating += stepAt(i) * ((result === 'win' ? 1 : 0) - 0.5);
    return rated(i, Math.round(rating), { result, opponentRating });
  });
}
const same = (n: number, strength = 1200) => Array.from({ length: n }, () => strength);
const report = (games: RatedGame[], range: number | null) => ratingReport(games, range)!;

describe('ratingReport', () => {
  it('calls luck a change about 1 time in 20', () => {
    const verdicts = (range: number) =>
      Array.from({ length: 400 }, (_, seed) => {
        // 100 games to get to a rating that is not exactly the strength, like a real one.
        const games = play(same(100 + range), 1200, seed);
        return report(games, range).verdict;
      });
    for (const range of [20, 50, 100]) {
      const wrong = verdicts(range).filter((v) => v === 'up' || v === 'down').length;
      expect(wrong / 400).toBeGreaterThan(0.02);
      expect(wrong / 400).toBeLessThan(0.075);
    }
  });

  it('sees a player who really got better', () => {
    let up = 0;
    let probably = 0;
    for (let seed = 0; seed < 100; seed++) {
      const strengths = [...same(100), ...Array.from({ length: 200 }, (_, i) => 1200 + i)];
      const { verdict } = report(play(strengths, 1200, seed), 200);
      if (verdict === 'up') up++;
      if (verdict === 'probably up') probably++;
    }
    expect(up).toBeGreaterThan(60);
    expect(up + probably).toBeGreaterThan(95);
  });

  it('starts a range at the rating before its first game', () => {
    const games = [1200, 1208, 1216, 1224, 1232].map((r, i) => rated(i, r));
    const r = report([...games].reverse(), 2);
    expect(r).toMatchObject({ games: 2, total: 5, from: 1216, to: 1232, change: 16 });
    expect(r.points.map((p) => p.rating)).toEqual([1216, 1224, 1232]);
    expect(r.points[0]!.luck).toBe(0);
    // All games: nothing came before the first one, so its own rating is the start.
    expect(report(games, null)).toMatchObject({ games: 5, from: 1200, change: 32, overall: null });
    expect(report(games, 50)).toMatchObject({ games: 5, from: 1200, overall: null });
    expect(r.overall).toEqual({ games: 5, change: 32, verdict: 'too few games' });
  });

  it('keeps the long view next to a level stretch', () => {
    // Better by 300 points long ago, and at the same strength since then.
    const strengths = [
      ...same(50),
      ...Array.from({ length: 300 }, (_, i) => 1200 + i),
      ...same(200, 1500),
    ];
    const r = report(play(strengths, 1200, 2), 100);
    expect(r.verdict).toBe('level');
    expect(r.overall).toMatchObject({ games: 550, verdict: 'up' });
  });

  it('gives no verdict on a handful of games', () => {
    expect(report(play(same(9), 1200, 1), null).verdict).toBe('too few games');
  });

  it('leaves out the first games of a new account', () => {
    // From 800 to 1500 in ever smaller steps, then 80 normal games.
    const stepAt = (i: number) => Math.max(16, 300 - i * 25);
    const games = play(same(100, 1500), 800, 3, stepAt);
    const r = report(games, null);
    expect(r.settling).toBeGreaterThan(5);
    expect(r.settling).toBeLessThan(20);
    expect(r.games).toBe(100 - r.settling);
    expect(Math.abs(r.change)).toBeLessThan(200);
    expect(r.peak.rating).toBe(Math.max(...games.slice(r.settling).map((g) => g.rating)));
  });

  it('allows more swing after a gap in the games', () => {
    const before = play(same(30), 1200, 5);
    const after = play(same(30), 1200, 6).map((g, i) => ({
      ...g,
      id: `later${i}`,
      playedAt: (200 + i) * DAY,
      rating: g.rating + 90,
      opponentRating: g.opponentRating! + 90,
    }));
    const whole = report(before, null);
    const gap = report([...before, ...after], null);
    expect(gap.luck).toBeGreaterThan(whole.luck);
    expect(gap.points[29]!.luck).toBeLessThan(gap.points[30]!.luck);
    // It doesn't grow any more: nobody knows how many games are missing.
    expect(gap.points[30]!.luck).toBe(gap.points.at(-1)!.luck);
  });

  it('leaves out unrated games', () => {
    const games = [
      rated(0, 1200),
      rated(1, 1208),
      // Beating a stronger player without a point gained: that game was unrated.
      rated(2, 1208, { opponentRating: 1400 }),
      rated(3, 1200, { result: 'loss' }),
      // A win against a much weaker player can really give nothing.
      rated(4, 1200, { opponentRating: 500 }),
      // Without the opponent's rating nobody can tell.
      rated(5, 1200, { opponentRating: null }),
    ];
    const r = report(games, null);
    expect(r.points.map((p) => p.id)).toEqual(['g0', 'g1', 'g3', 'g4', 'g5']);
    expect(r).toMatchObject({ games: 5, total: 5, streak: 2 });
    expect(r.bestWin!.rating).toBe(1208);
  });

  it('counts results, the best win and the longest streak', () => {
    const list: [GameResult, number | null][] = [
      ['win', 1300],
      ['win', 1250],
      ['draw', 1500],
      ['win', null],
      ['loss', 1600],
      ['win', 1310],
    ];
    const games = list.map(([result, opponentRating], i) =>
      rated(i, 1200 + i, { result, opponentRating }),
    );
    const r: RatingReport = report(games, null);
    expect(r.record).toEqual({ win: 4, draw: 1, loss: 1 });
    expect(r.scorePct).toBe(75);
    expect(r.streak).toBe(2);
    expect(r.bestWin).toMatchObject({ id: 'g5', rating: 1310 });
    expect(r.opponents).toBe(1392);
    expect(r.peak).toEqual({ rating: 1205, playedAt: 5 * DAY });
  });

  it('is null without games', () => {
    expect(ratingReport([], null)).toBeNull();
  });
});

describe('usualSwing', () => {
  it('grows with the games and then levels off', () => {
    const [ten, hundred, thousand, many] = [10, 100, 1000, Infinity].map((n) => usualSwing(n));
    expect(ten!).toBeLessThan(hundred!);
    // 37 points for one rating, times √2 because both ends swing.
    expect(many!).toBeCloseTo(53, 0);
    expect(thousand!).toBeCloseTo(many!, 3);
    expect(usualSwing(100, 16, 0.5)).toBeLessThan(hundred!);
  });

  it('chanceAbove is the upper tail of the bell curve', () => {
    expect(chanceAbove(0)).toBeCloseTo(0.5, 6);
    expect(chanceAbove(1)).toBeCloseTo(0.158655, 6);
    expect(chanceAbove(2)).toBeCloseTo(0.02275, 6);
    expect(chanceAbove(-1)).toBeCloseTo(0.841345, 6);
  });
});
