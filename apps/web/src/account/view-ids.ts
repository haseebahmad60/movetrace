import { firstMoverOf, moverOf, otherViewId, plainId } from '@movetrace/core';
import { db } from '../data/db';

/** Which row of this browser the server means by a game and a ply. */
export type LocalGameId = (plainGameId: string, ply: number) => string;

/**
 * The server names puzzles without the account ("chesscom:7:12"). That is enough: a move has
 * one player, so the ply says whose mistake it is. When both players of a game are here
 * (D-272), this finds the view that made the move.
 */
export async function localGameIds(gameIds: Iterable<string>): Promise<LocalGameId> {
  const ids = [...new Set([...gameIds].map(plainId))];
  const found = await db.games.bulkGet(ids);
  const games = new Map(found.flatMap((g) => (g ? [[g.id, g] as const] : [])));
  return (id, ply) => {
    const g = games.get(id);
    if (!g || moverOf(ply, firstMoverOf(g.pgn)) === g.color) return id;
    return otherViewId(id, g.opponent);
  };
}

export const gameOfPuzzle = (puzzleId: string) => puzzleId.slice(0, puzzleId.lastIndexOf(':'));
export const plyOfPuzzle = (puzzleId: string) =>
  Number(puzzleId.slice(puzzleId.lastIndexOf(':') + 1));
