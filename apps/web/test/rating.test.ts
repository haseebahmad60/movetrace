import { beforeEach, describe, expect, it } from 'vitest';
import { ratingReport, type Game, type RatingReport } from '@movetrace/core';
import { ratingText } from '../src/progress/rating-text';
import { db, type StoredMistake } from '../src/data/db';
import { loadLearned } from '../src/progress/progress';
import { loadPlayed, oneRating } from '../src/progress/rating';
import { setScopeAccount } from '../src/data/scope';

const game = (n: number, over: Partial<Game> = {}): Game => ({
  id: `chesscom:${n}`,
  platform: 'chesscom',
  platformGameId: String(n),
  account: 'bob',
  url: 'https://www.chess.com/game/live/1',
  pgn: '1. e4 *',
  playedAt: n * 1000,
  timeClass: 'rapid',
  timeControl: '600',
  color: 'white',
  result: 'win',
  opponent: 'x',
  playerRating: 1200 + n,
  opponentRating: 1200,
  openingEco: null,
  ...over,
});

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  setScopeAccount('');
});

describe('the games behind the rating (D-390)', () => {
  it('counts all imported games, and puts the most analyzed time control first', async () => {
    await db.games.bulkAdd([
      ...[1, 2, 3].map((n) => game(n, { timeClass: 'blitz' })),
      game(4),
      game(5, { playerRating: null }),
    ]);
    await db.analyses.add({ gameId: 'chesscom:4', depth: 14, positions: [], analyzedAt: 1, ms: 1 });
    const { classes, rated } = await loadPlayed();
    expect(classes).toEqual([
      { timeClass: 'rapid', games: 2, analyzed: 1 },
      { timeClass: 'blitz', games: 3, analyzed: 0 },
    ]);
    // A game without a rating can't be on the chart.
    expect(rated.map((g) => g.id)).not.toContain('chesscom:5');
  });

  it('never mixes the ratings of two accounts', async () => {
    await db.games.bulkAdd([game(1), game(2), game(3, { account: 'amy', playerRating: 2000 })]);
    const both = (await loadPlayed()).rated;
    expect(oneRating(both, 'rapid', null)).toBeNull();
    setScopeAccount('bob');
    const { rated } = await loadPlayed();
    expect(oneRating(rated, 'rapid', null)).toMatchObject({ account: 'bob', from: 1201, to: 1202 });
    expect(oneRating(rated, 'blitz', null)).toBeNull();
  });
});

describe('ratingText', () => {
  const base = ratingReport(
    Array.from({ length: 30 }, (_, i) => ({
      id: `g${i}`,
      account: 'bob',
      playedAt: i,
      timeClass: 'rapid' as const,
      result: i % 2 ? ('win' as const) : ('loss' as const),
      rating: 1200 + (i % 2) * 8,
      opponent: 'x',
      opponentRating: 1200,
    })),
    null,
  )!;
  const text = (over: Partial<RatingReport>) => ratingText({ ...base, ...over });

  it('says yes only beyond the usual swing, and colors nothing else', () => {
    expect(base.verdict).toBe('level');
    expect(ratingText(base)).toMatchObject({
      answer: 'You are holding your level.',
      tone: 'neutral',
      what: 'Your rapid rating went up 8 points in your last 30 games, from 1200 to 1208.',
    });
    expect(text({ verdict: 'up' }).tone).toBe('good');
    expect(text({ verdict: 'down' }).tone).toBe('bad');
    expect(text({ verdict: 'probably down' }).tone).toBe('neutral');
  });

  it('gives the odds when it is not sure', () => {
    const t = text({ verdict: 'probably up', chance: 0.123, change: 40, to: 1240 });
    expect(t.sure).toContain('Luck alone gives a rise this big about 1 time in 8.');
    expect(text({ verdict: 'probably down', chance: 0.05, change: -60, to: 1140 }).sure).toContain(
      'a drop this big about 1 time in 20',
    );
  });

  it('adds the long view, and says when that is more than luck', () => {
    const long = (over: Partial<NonNullable<RatingReport['overall']>>) =>
      text({ overall: { games: 819, change: 233, verdict: 'up', ...over } }).what;
    expect(long({})).toContain(
      '1208. Over all 819 games it went up 233 points, which is more than luck.',
    );
    expect(long({ change: -1, verdict: 'level' })).toMatch(/it went down 1 point\.$/);
  });

  it('has words for no change and for few games', () => {
    const same = text({ change: 0, to: 1200 });
    expect(same.what).toBe('Your rapid rating is where it was 30 games ago: 1200.');
    expect(same.sure).toMatch(/points over 30 games\.$/);
    const one = text({ verdict: 'too few games', games: 1, points: base.points.slice(0, 1) });
    expect(one).toMatchObject({
      answer: 'Too few games to say.',
      what: 'Your rapid rating is 1208.',
    });
  });
});

describe('loadLearned (D-392)', () => {
  it('counts one puzzle per position, by where it stands', async () => {
    const mistake = (n: number, positionKey: string) =>
      ({
        id: `chesscom:${n}:1`,
        gameId: `chesscom:${n}`,
        positionKey,
        fenBefore: '8 w',
        bestUci: positionKey,
        drop: 30,
      }) as StoredMistake;
    const review = (n: number, retired: boolean) => ({
      puzzleId: `chesscom:${n}:1`,
      dueAt: 9_999,
      intervalDays: 1,
      ease: 2.5,
      successStreak: 1,
      retired,
    });
    await db.mistakes.bulkAdd([
      mistake(1, 'a'),
      mistake(2, 'a'),
      mistake(3, 'b'),
      mistake(4, 'c'),
      mistake(5, 'd'),
    ]);
    await db.reviews.bulkAdd([review(1, true), review(3, false)]);
    expect(await loadLearned()).toEqual({ learned: 1, learning: 1, waiting: 2 });
  });
});
