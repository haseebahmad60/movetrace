import { comparedGames, errorTactics, gameFacts, type Game, type GameFacts } from '@movetrace/core';
import { analysisTimes, db, eachOf, TACTIC_RULES, type GameKeys } from '../data/db';
import { reportError } from '../errors';
import { scopedGames } from '../data/scope';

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
  { analyzedAt: number; pgn: string; tagged: boolean; facts: GameFacts | null }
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

/** The games whose tactics were named by today's rules, with the time of that analysis. */
async function tacticTimes(): Promise<Map<string, number>> {
  const [ids, named] = await db.transaction('r', db.gameKeys, () =>
    Promise.all([
      db.gameKeys.orderBy('[tactics.analyzedAt+tactics.rules]').primaryKeys(),
      db.gameKeys.orderBy('[tactics.analyzedAt+tactics.rules]').keys(),
    ]),
  );
  const times = ids.flatMap((id, i) => {
    const [analyzedAt, rules] = named[i] as unknown as [number, number];
    return rules === TACTIC_RULES ? [[id, analyzedAt] as const] : [];
  });
  return new Map(times);
}

export async function loadGameFacts(): Promise<FactsData> {
  const [all, analyzedAt, namedAt] = await Promise.all([
    scopedGames(),
    analysisTimes(),
    tacticTimes(),
  ]);
  const games = all.filter((g) => analyzedAt.has(g.id));
  /** The facts made before, while everything they were made from is still the same. */
  const kept = (g: Game) => {
    const hit = cache.get(g.id);
    const time = analyzedAt.get(g.id);
    const same = hit && hit.analyzedAt === time && hit.pgn === g.pgn;
    // Tactics of an older analysis are about other mistakes.
    return same && hit.tagged === (namedAt.get(g.id) === time) ? hit : undefined;
  };
  const fresh = new Map(games.filter((g) => !kept(g)).map((g) => [g.id, g]));
  const rowOf = new Map<string, GameKeys>();
  await eachOf('gameKeys', [...fresh.keys()], (k) => rowOf.set(k.gameId, k));
  await eachOf('analyses', [...rowOf.keys()], (a) => {
    const g = fresh.get(a.gameId)!;
    const { keys, tactics } = rowOf.get(g.id)!;
    const tagged = tactics?.analyzedAt === a.analyzedAt && tactics.rules === TACTIC_RULES;
    cache.set(g.id, {
      analyzedAt: a.analyzedAt,
      pgn: g.pgn,
      tagged,
      facts: gameFacts(g, a, keys, tagged ? tactics.byPly : null),
    });
  });

  const out: FactsData = { games: [], missingKeys: 0, unreadable: 0, untagged: [] };
  for (const g of games) {
    const hit = kept(g);
    if (!hit) out.missingKeys++;
    else if (hit.facts) out.games.push(hit.facts);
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
