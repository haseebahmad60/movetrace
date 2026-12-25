import type { DejaVuGame } from './deja-vu';
import { positionKey } from './position-key';
import { visitAt } from './spots';

/*
 * The moves a player repeats, checked in every game (D-520). A full analysis scores every
 * position of a game, which takes hours for a thousand games. To find a repeated mistake two
 * scores are enough: the position, and the one after the player's move. That is about one
 * search in fifty.
 */

/** A position from this many games is a repeated one. */
const MIN_GAMES = 2;

export interface OpenRepeats {
  /** The keys of the positions the engine has to search, the most reached position first. */
  keys: string[];
  /** The games with a move in a repeated position that has no score yet. */
  games: Set<string>;
}

/** What the engine still has to look at before every move in a repeated position has a score. */
export function openRepeats(games: readonly DejaVuGame[]): OpenRepeats {
  const visits = new Map<string, { game: DejaVuGame; ply: number }[]>();
  for (const game of games) {
    const seen = new Set<string>();
    game.fens.forEach((_, ply) => {
      const key = visitAt(game, ply)?.key;
      if (!key || seen.has(key)) return;
      seen.add(key);
      const had = visits.get(key);
      if (had) had.push({ game, ply });
      else visits.set(key, [{ game, ply }]);
    });
  }

  const keys = new Set<string>();
  const open = new Set<string>();
  const repeated = [...visits.values()].filter((list) => list.length >= MIN_GAMES);
  for (const { game, ply } of repeated.sort((a, b) => b.length - a.length).flat()) {
    const next = game.fens[ply + 1];
    // Nothing comes after the last move of a game. Only a full analysis scores that one.
    if (!next || game.drops?.[ply] != null) continue;
    open.add(game.id);
    if (game.win?.[ply] == null) keys.add(positionKey(game.fens[ply]!));
    if (game.win?.[ply + 1] == null) keys.add(positionKey(next));
  }
  return { keys: [...keys], games: open };
}
