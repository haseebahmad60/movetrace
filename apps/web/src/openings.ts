import {
  EXPLORER_PLIES,
  openingFamily,
  pgnSans,
  winChanceAt,
  type OpeningBook,
  type OpeningGame,
} from '@movetrace/core';
import { db } from './db';
import { scopedGames } from './scope';

/**
 * Every game reduced to its opening: the first moves, the positions they pass through and,
 * when analyzed, the player's win chance at each step (decision D-100). The position keys
 * come from the cache deja vu uses (fillKeyCache makes them); a game without them has none.
 */
export async function loadOpeningGames(): Promise<OpeningGame[]> {
  const games = await scopedGames();
  const ids = games.map((g) => g.id);
  const [keys, analyses] = await Promise.all([db.gameKeys.bulkGet(ids), db.analyses.bulkGet(ids)]);
  return games.map((g, i) => {
    const positions = analyses[i]?.positions.slice(0, EXPLORER_PLIES + 1);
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
      keys: (keys[i]?.keys ?? []).slice(0, EXPLORER_PLIES),
      win: positions?.length ? positions.map((p, ply) => winChanceAt(p.eval, ply, g.color)) : null,
      best: positions?.length ? positions.map((p) => p.bestUci) : null,
    };
  });
}

let book: Promise<OpeningBook> | null = null;

/** The names of known opening positions. Loaded once, on the first visit to Openings. */
export function loadOpeningBook(): Promise<OpeningBook> {
  book ??= import('./data/opening-names.json')
    .then((m) => m.default as OpeningBook)
    .catch((err: unknown) => {
      // Names are an extra: without them everything else on the page still works.
      console.warn('Opening names could not load', err);
      book = null;
      return {};
    });
  return book;
}
