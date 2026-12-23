import type { GameResult } from './game';
import { spotNews, type Spot, type SpotNews } from './spots';

/*
 * "Your week" on the home page (D-252): what you played and trained in the last seven days,
 * and what those games say about old mistakes. Seven days back from now rather than a
 * calendar week, so it is not empty every Monday.
 */

export const WEEK_MS = 7 * 86_400_000;

export interface WeekGame {
  id: string;
  playedAt: number;
  result: GameResult;
  analyzed: boolean;
}

export interface WeekSummary {
  games: number;
  record: Record<GameResult, number>;
  analyzed: number;
  /** Puzzle tries, and how many were solved. */
  tried: number;
  solved: number;
  /** The same for the seven days before, to compare with. */
  before: { games: number; solved: number };
  /** Old mistakes whose position came up again this week: played right, or wrong again. */
  right: SpotNews[];
  wrong: SpotNews[];
}

export function weekSummary(input: {
  games: readonly WeekGame[];
  attempts: readonly { attemptedAt: number; solved: boolean }[];
  /** Spots seen in two games or more (findSpots). */
  spots: readonly Spot[];
  now: number;
}): WeekSummary {
  const { now } = input;
  const thisWeek = (at: number) => at > now - WEEK_MS && at <= now;
  const lastWeek = (at: number) => at > now - 2 * WEEK_MS && at <= now - WEEK_MS;
  const games = input.games.filter((g) => thisWeek(g.playedAt));
  const tries = input.attempts.filter((a) => thisWeek(a.attemptedAt));
  const record = { win: 0, draw: 0, loss: 0 };
  for (const g of games) record[g.result]++;
  const news = spotNews(input.spots, new Set(games.map((g) => g.id)));
  return {
    games: games.length,
    record,
    analyzed: games.filter((g) => g.analyzed).length,
    tried: tries.length,
    solved: tries.filter((a) => a.solved).length,
    before: {
      games: input.games.filter((g) => lastWeek(g.playedAt)).length,
      solved: input.attempts.filter((a) => a.solved && lastWeek(a.attemptedAt)).length,
    },
    right: news.filter((n) => n.verdict === 'right'),
    wrong: news.filter((n) => n.verdict !== 'right'),
  };
}
