import {
  ratingReport,
  type Game,
  type RatedGame,
  type RatingReport,
  type TimeClass,
} from '@movetrace/core';
import { db } from '../data/db';
import { scopedGames } from '../data/scope';

/*
 * The games behind the rating on the Progress page and the home page (D-390). They need no
 * analysis, so every imported game counts and the answer is there at once.
 */

/** One time control, with how many games were imported and how many of them analyzed. */
export interface PlayedClass {
  timeClass: TimeClass;
  games: number;
  analyzed: number;
}

/** The time controls in these games, the most analyzed one first, then the most played one. */
export function playedClasses(
  games: readonly Game[],
  isAnalyzed: (id: string) => boolean,
): PlayedClass[] {
  const out = new Map<TimeClass, PlayedClass>();
  for (const g of games) {
    const row = out.get(g.timeClass) ?? { timeClass: g.timeClass, games: 0, analyzed: 0 };
    row.games++;
    if (isAnalyzed(g.id)) row.analyzed++;
    out.set(g.timeClass, row);
  }
  return [...out.values()].sort((a, b) => b.analyzed - a.analyzed || b.games - a.games);
}

export const ratedGames = (games: readonly Game[]): RatedGame[] =>
  games.flatMap((g) =>
    g.playerRating === null
      ? []
      : {
          id: g.id,
          account: g.account,
          playedAt: g.playedAt,
          timeClass: g.timeClass,
          result: g.result,
          rating: g.playerRating,
          opponent: g.opponent,
          opponentRating: g.opponentRating,
        },
  );

export interface Played {
  classes: PlayedClass[];
  rated: RatedGame[];
}

export async function loadPlayed(): Promise<Played> {
  const [games, analyzed] = await Promise.all([
    scopedGames(),
    db.analyses.toCollection().primaryKeys(),
  ]);
  const done = new Set(analyzed);
  return { classes: playedClasses(games, (id) => done.has(id)), rated: ratedGames(games) };
}

/** The accounts behind these games. Each one has its own rating. */
export const accountsOf = (rated: readonly RatedGame[]) => [
  ...new Set(rated.map((g) => g.account)),
];

/** The rating in one time control. Null without rated games, or with two accounts together. */
export function oneRating(
  rated: readonly RatedGame[],
  timeClass: TimeClass,
  range: number | null,
): RatingReport | null {
  const games = rated.filter((g) => g.timeClass === timeClass);
  return accountsOf(games).length === 1 ? ratingReport(games, range) : null;
}
