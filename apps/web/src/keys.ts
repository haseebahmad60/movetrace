import { pliesFromPgn, positionKey } from '@movetrace/core';
import type { GameKeys } from './db';

/**
 * Each game's position keys, from its PGN. A PGN that can't be read gives no keys
 * instead of an error, so one damaged game never stops the others (D-061).
 */
export function replayKeys(games: { id: string; pgn: string }[]): GameKeys[] {
  return games.map(({ id, pgn }) => {
    try {
      return { gameId: id, keys: pliesFromPgn(pgn).map((p) => positionKey(p.fenBefore)) };
    } catch {
      return { gameId: id, keys: [] };
    }
  });
}
