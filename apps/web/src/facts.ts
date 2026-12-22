import { gameFacts, type GameFacts } from '@movetrace/core';
import { db } from './db';
import { scopedGames } from './scope';

/*
 * The per-move facts behind "You and your opponents" and "Explore" (D-111, D-112).
 * Everything comes from analyses already in this browser; the engine doesn't run again.
 */

/**
 * Facts already read, so a finished analysis only costs one new game, not all of them.
 * The stored analysis and game can change (reanalysis, backup), so each entry remembers
 * what it was made from.
 */
const cache = new Map<
  string,
  { analyzedAt: number; pgn: string; keys: number; facts: GameFacts | null }
>();

export interface FactsData {
  games: GameFacts[];
  /** Analyzed games whose position keys aren't saved yet (see gameKeys in db.ts). */
  missingKeys: number;
  /** Analyzed games whose moves and engine scores don't line up. */
  unreadable: number;
}

export async function loadGameFacts(): Promise<FactsData> {
  const [games, analyses, keyRows] = await Promise.all([
    scopedGames(),
    db.analyses.toArray(),
    db.gameKeys.toArray(),
  ]);
  const analysisOf = new Map(analyses.map((a) => [a.gameId, a]));
  const keysOf = new Map(keyRows.map((k) => [k.gameId, k.keys]));
  const out: FactsData = { games: [], missingKeys: 0, unreadable: 0 };
  for (const g of games) {
    const a = analysisOf.get(g.id);
    if (!a) continue;
    const keys = keysOf.get(g.id);
    if (!keys) {
      out.missingKeys++;
      continue;
    }
    let hit = cache.get(g.id);
    if (!hit || hit.analyzedAt !== a.analyzedAt || hit.pgn !== g.pgn || hit.keys !== keys.length) {
      hit = {
        analyzedAt: a.analyzedAt,
        pgn: g.pgn,
        keys: keys.length,
        facts: gameFacts(g, a, keys),
      };
      cache.set(g.id, hit);
    }
    if (hit.facts) out.games.push(hit.facts);
    else out.unreadable++;
  }
  return out;
}
