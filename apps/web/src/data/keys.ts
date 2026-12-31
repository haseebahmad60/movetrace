import { pliesFromPgn, positionKey, quickKeys } from '@movetrace/core';
import type { GameKeys } from './db';

/**
 * Each game's position keys, from its PGN. The quick reader does nearly all of them, and
 * chess.js the rest: a game from a set-up position, or moves written in another way (D-632).
 * A PGN that can't be read gives no keys instead of an error, so one damaged game never stops
 * the others (D-061).
 */
export function replayKeys(games: { id: string; pgn: string }[]): GameKeys[] {
  return games.map(({ id, pgn }) => {
    try {
      const keys = quickKeys(pgn) ?? pliesFromPgn(pgn).map((p) => positionKey(p.fenBefore));
      return { gameId: id, keys };
    } catch {
      return { gameId: id, keys: [] };
    }
  });
}
