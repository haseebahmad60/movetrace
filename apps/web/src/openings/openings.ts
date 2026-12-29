import {
  EXPLORER_PLIES,
  openingFamily,
  pgnSans,
  firstMoverOf,
  winChanceAt,
  type OpeningBook,
  type OpeningGame,
} from '@movetrace/core';
import { db } from '../data/db';
import { positionEvals } from '../dejavu/dejavu';
import { loadOpeningNames } from './opening-names';
import { scopedGames } from '../data/scope';
import { reportError } from '../errors';

/**
 * Every game reduced to its opening: the first moves, the positions they pass through and,
 * where the engine has looked, the player's win chance (decision D-100). The position keys
 * come from the cache deja vu uses (fillKeyCache makes them); a game without them has none.
 */
export async function loadOpeningGames(): Promise<OpeningGame[]> {
  const games = await scopedGames();
  const ids = games.map((g) => g.id);
  const [allKeys, analyses, repeated] = await Promise.all([
    db.gameKeys.bulkGet(ids),
    db.analyses.bulkGet(ids),
    positionEvals(),
  ]);
  return games.map((g, i) => {
    const keys = allKeys[i]?.keys ?? [];
    const analysis = analyses[i]?.positions;
    // Of a game that isn't analyzed, only the repeated positions have a score (D-520).
    const positions = (analysis ?? keys.map((k) => repeated.get(k))).slice(0, EXPLORER_PLIES + 1);
    const first = firstMoverOf(g.pgn);
    return {
      id: g.id,
      color: g.color,
      result: g.result,
      timeClass: g.timeClass,
      playedAt: g.playedAt,
      opponent: g.opponent,
      playerRating: g.playerRating,
      opponentRating: g.opponentRating,
      opening: openingFamily(g.pgn),
      sans: pgnSans(g.pgn).slice(0, EXPLORER_PLIES),
      keys: keys.slice(0, EXPLORER_PLIES),
      analyzed: !!analysis?.length,
      win: positions.map((p, ply) => (p ? winChanceAt(p.eval, ply, g.color, first) : null)),
      best: positions.map((p) => p?.bestUci ?? null),
    };
  });
}

/**
 * The names of known opening positions. They are an extra: if the file can't load, the page
 * works without names and the next visit tries again.
 */
export function loadOpeningBook(): Promise<OpeningBook> {
  return loadOpeningNames().catch((err: unknown) => {
    reportError(err, 'Opening names');
    return {};
  });
}
