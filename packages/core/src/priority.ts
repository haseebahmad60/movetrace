import { COST_GAMES, MIN_COST, type Insight } from './insights';
import { compareRatios, isClear, type Part } from './chess-insights';
import { isSlip, type Spot } from './spots';

/*
 * One answer to "what should I work on?" (D-251), and whether practice shows in later games
 * (D-253).
 */

/** A repeated mistake counts only when it was made in this many of your newest games. */
export const REPEAT_GAMES = 200;

export type Priority =
  /** Something you do clearly worse than your opponents. */
  | { kind: 'weakness'; cost: number; insight: Insight }
  /** One mistake you keep making in the same position, counted over your newest `games`. */
  | { kind: 'repeat'; cost: number; spot: Spot; slips: number; games: number };

/**
 * The one thing to work on now. Both kinds are measured in the same coin, game points per
 * COST_GAMES games: what a weakness costs beyond what it costs your opponents, and what a
 * repeated mistake costs in all, since the right move there never repeats it. The bigger one
 * wins, if it costs at least MIN_COST. Null when nothing does: then the usual daily training
 * is the answer.
 *
 * `gameIds` are your newest games, newest first; only slips in the newest REPEAT_GAMES
 * count, so a habit you dropped a year ago is not brought up. `resting` leaves out mistakes
 * that were drilled and have not come back since.
 */
export function pickPriority(
  insights: readonly Insight[],
  spots: readonly Spot[],
  gameIds: readonly string[],
  resting: (spot: Spot) => boolean = () => false,
): Priority | null {
  const recent = new Set(gameIds.slice(0, REPEAT_GAMES));
  const options: Priority[] = [];
  const top = insights[0];
  if (top) options.push({ kind: 'weakness', cost: top.extraCost, insight: top });
  for (const spot of spots) {
    if (spot.status !== 'open' && spot.status !== 'improving') continue;
    const slips = spot.visits.filter((v) => recent.has(v.gameId) && isSlip(v.drop));
    if (slips.length < 2 || resting(spot)) continue;
    const lost = slips.reduce((s, v) => s + v.drop!, 0) / 100;
    const cost = Math.round((lost / recent.size) * COST_GAMES * 100) / 100;
    options.push({ kind: 'repeat', cost, spot, slips: slips.length, games: recent.size });
  }
  const best = options.sort((a, b) => b.cost - a.cost)[0];
  return best && best.cost >= MIN_COST ? best : null;
}

export interface CarryOver {
  /** Games that reached a mistake's position again after you practiced it. */
  after: { games: number; right: number };
  /** The same for returns without practice: after the first slip, before any practice. */
  without: { games: number; right: number };
  /** Set when the difference beats the usual swing between games. */
  verdict: 'better' | 'worse' | null;
}

/**
 * Does practice carry over into real games? (D-253)
 *
 * Both sides look only at games after the first slip in a position, so they start from the
 * same place: a mistake already made. What differs is whether it was practiced in between.
 * Comparing with the slips themselves instead would always look like progress, because a
 * position is on the list only because it went wrong.
 *
 * `practicedAt` gives the first time any of a spot's positions was practiced, or null.
 */
export function carryOver(
  spots: readonly Spot[],
  practicedAt: (spot: Spot) => number | null,
): CarryOver {
  /** Per game, because moves of one game are not independent. */
  const games = new Map<string, { a: Part; b: Part }>();
  /** One move counts once, also when an exact and a nearby spot share it. */
  const told = new Set<string>();
  for (const spot of spots) {
    const first = spot.visits.find((v) => isSlip(v.drop));
    if (!first) continue;
    const practiced = practicedAt(spot);
    for (const v of spot.visits) {
      const id = `${v.gameId}:${v.ply}`;
      if (v.drop === null || v.neutral || v.playedAt <= first.playedAt || told.has(id)) continue;
      told.add(id);
      const pair = games.get(v.gameId) ?? { a: { sum: 0, n: 0 }, b: { sum: 0, n: 0 } };
      games.set(v.gameId, pair);
      const side = practiced !== null && v.playedAt > practiced ? pair.a : pair.b;
      side.n++;
      if (!isSlip(v.drop)) side.sum++;
    }
  }
  const pairs = [...games.values()];
  const total = (side: 'a' | 'b') => ({
    games: pairs.reduce((s, p) => s + p[side].n, 0),
    right: pairs.reduce((s, p) => s + p[side].sum, 0),
  });
  const after = total('a');
  const without = total('b');
  const d = compareRatios(pairs);
  const enough = after.games >= MIN_CARRY_OVER && without.games >= MIN_CARRY_OVER;
  return {
    after,
    without,
    verdict: enough && isClear(d) ? (d.diff! > 0 ? 'better' : 'worse') : null,
  };
}

/** Fewer returns than this on a side is too little to compare. */
export const MIN_CARRY_OVER = 10;
