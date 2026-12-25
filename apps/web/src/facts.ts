import { comparedGames, errorTactics, gameFacts, type GameFacts } from '@movetrace/core';
import { db, TACTIC_RULES, type GameKeys } from './db';
import { reportError } from './errors';
import { scopedGames } from './scope';

/*
 * The per-move facts behind the Tutor and Insights views (D-111, D-112).
 * Everything comes from analyses already in this browser; the engine doesn't run again.
 */

/**
 * Facts already read, so a finished analysis only costs one new game, not all of them.
 * The stored analysis and game can change (reanalysis, backup), so each entry remembers
 * what it was made from.
 */
const cache = new Map<
  string,
  { analyzedAt: number; pgn: string; keys: number; tagged: boolean; facts: GameFacts | null }
>();

export interface FactsData {
  games: GameFacts[];
  /** Analyzed games whose position keys aren't saved yet (see gameKeys in db.ts). */
  missingKeys: number;
  /** Analyzed games whose moves and engine scores don't line up. */
  unreadable: number;
  /** Games in the comparison with opponents whose tactics aren't named yet (see tagTactics). */
  untagged: string[];
}

export async function loadGameFacts(): Promise<FactsData> {
  const [games, analyses, keyRows] = await Promise.all([
    scopedGames(),
    db.analyses.toArray(),
    db.gameKeys.toArray(),
  ]);
  const analysisOf = new Map(analyses.map((a) => [a.gameId, a]));
  const keysOf = new Map(keyRows.map((k) => [k.gameId, k]));
  const out: FactsData = { games: [], missingKeys: 0, unreadable: 0, untagged: [] };
  for (const g of games) {
    const a = analysisOf.get(g.id);
    if (!a) continue;
    const row = keysOf.get(g.id);
    if (!row) {
      out.missingKeys++;
      continue;
    }
    const { keys } = row;
    // Tactics of an older analysis are about other mistakes.
    const saved = row.tactics;
    const tactics =
      saved?.analyzedAt === a.analyzedAt && saved.rules === TACTIC_RULES ? saved.byPly : null;
    let hit = cache.get(g.id);
    if (
      !hit ||
      hit.analyzedAt !== a.analyzedAt ||
      hit.pgn !== g.pgn ||
      hit.keys !== keys.length ||
      hit.tagged !== (tactics !== null)
    ) {
      hit = {
        analyzedAt: a.analyzedAt,
        pgn: g.pgn,
        keys: keys.length,
        tagged: tactics !== null,
        facts: gameFacts(g, a, keys, tactics),
      };
      cache.set(g.id, hit);
    }
    if (hit.facts) out.games.push(hit.facts);
    else out.unreadable++;
  }
  out.untagged = comparedGames(out.games)
    .filter((g) => !g.tagged)
    .map((g) => g.id);
  return out;
}

/** The page gets a turn after this long, so naming tactics never freezes it. */
const SLICE_MS = 30;
let tagging: Promise<void> | null = null;

/**
 * Names the tactics in both players' errors for these games and saves them next to the
 * position keys (D-250). Takes some milliseconds per error, but only once per analysis. A
 * game that fails is reported and saved without tactics, so it is not tried forever.
 */
export function tagTactics(ids: readonly string[]): Promise<void> {
  tagging ??= tagAll(ids).finally(() => (tagging = null));
  return tagging;
}

/** Games saved at once. Every save makes the open reports read their data again. */
const TAG_BATCH = 50;

async function tagAll(ids: readonly string[]) {
  let sliceStart = performance.now();
  const ready: { key: string; changes: { tactics: NonNullable<GameKeys['tactics']> } }[] = [];
  for (const id of ids) {
    const [g, a, k] = await Promise.all([
      db.games.get(id),
      db.analyses.get(id),
      db.gameKeys.get(id),
    ]);
    if (!g || !a || !k) continue;
    let byPly = {};
    const old = k.tactics?.analyzedAt === a.analyzedAt ? k.tactics.byPly : null;
    try {
      const facts = gameFacts(g, a, k.keys);
      if (facts) byPly = errorTactics(facts, g.pgn, a.positions, k.keys, old);
    } catch (err) {
      reportError(err, 'Naming tactics');
    }
    ready.push({
      key: id,
      changes: { tactics: { analyzedAt: a.analyzedAt, byPly, rules: TACTIC_RULES } },
    });
    // An update and not a put: the game may be deleted or analyzed again meanwhile. Then the
    // date does not match its new analysis and the tactics are ignored.
    if (ready.length >= TAG_BATCH) await db.gameKeys.bulkUpdate(ready.splice(0));
    if (performance.now() - sliceStart > SLICE_MS) {
      await new Promise((r) => setTimeout(r, 0));
      sliceStart = performance.now();
    }
  }
  await db.gameKeys.bulkUpdate(ready);
}
