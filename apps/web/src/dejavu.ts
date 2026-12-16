import {
  dejaVuKey,
  pliesFromPgn,
  repeatedPositions,
  repeatedStructures,
  type DejaVuGame,
  type RepeatedPattern,
} from '@movetrace/core';
import { db, type StoredMistake } from './db';

export type PatternKind = 'positions' | 'structures';

export interface DejaVuData {
  positions: RepeatedPattern[];
  structures: RepeatedPattern[];
  /** The player's color in each game, for building mistake keys. */
  colorOf: Map<string, DejaVuGame['color']>;
}

/** The deja vu key of a mistake, in the same "color|key" form as the patterns. */
export function mistakeKey(
  m: StoredMistake,
  kind: PatternKind,
  colorOf: DejaVuData['colorOf'],
): string | null {
  const color = colorOf.get(m.gameId);
  if (!color) return null;
  return dejaVuKey(color, kind === 'positions' ? m.positionKey : m.structureKey);
}

async function loadGames(): Promise<DejaVuGame[]> {
  const games = await db.games.toArray();
  const out: DejaVuGame[] = [];
  for (const g of games) {
    try {
      out.push({
        id: g.id,
        color: g.color,
        result: g.result,
        fens: pliesFromPgn(g.pgn).map((p) => p.fenBefore),
      });
    } catch {
      // A game chess.js can't replay is skipped, not fatal.
    }
  }
  return out;
}

/**
 * Replaying every game takes a moment, so the result is kept until the number of games
 * or mistakes changes. Both the Deja vu page and the puzzle queue use it.
 */
let cache: { stamp: string; data: Promise<DejaVuData> } | null = null;

export async function loadDejaVu(): Promise<DejaVuData> {
  const stamp = `${await db.games.count()}:${await db.mistakes.count()}`;
  if (cache?.stamp !== stamp) cache = { stamp, data: compute() };
  return cache.data;
}

async function compute(): Promise<DejaVuData> {
  const [games, mistakes] = await Promise.all([loadGames(), db.mistakes.toArray()]);
  const colorOf = new Map(games.map((g) => [g.id, g.color]));
  const keys = (kind: PatternKind) =>
    mistakes.map((m) => mistakeKey(m, kind, colorOf)).filter((k): k is string => k !== null);
  return {
    positions: repeatedPositions(games, keys('positions')),
    structures: repeatedStructures(games, keys('structures')),
    colorOf,
  };
}
