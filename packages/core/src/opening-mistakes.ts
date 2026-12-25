import type { DejaVuGame } from './deja-vu';
import type { Color } from './eval';
import { INSIGHT_PLIES } from './opening-explorer';
import type { MoveTests } from './same-mistake';
import {
  byCost,
  findSpots,
  makeSpot,
  sameMove,
  SPOT_DEFAULTS,
  visitsByKey,
  type Spot,
  type SpotVisit,
} from './spots';

/*
 * What keeps going wrong in your openings (D-100, D-523): the mistakes that Deja vu lists, and
 * habits that lose a little every time. Both are spots, so both get the same drill.
 */

/** About half a pawn in an even position. Once it is nothing, but every game adds it up. */
export const HABIT_DROP = 5;

const lost = (visits: readonly SpotVisit[]) => visits.reduce((s, v) => s + (v.drop ?? 0), 0);

/**
 * The spot of a position where one move loses at least HABIT_DROP on average. Here each game
 * with that move counts as going wrong: 6 points in 11 games cost more than one blunder.
 * Null when the player has no such habit in the position.
 */
export function habitSpot(color: Color, visits: readonly SpotVisit[]): Spot | null {
  const byMove = new Map<string, SpotVisit[]>();
  for (const v of visits) if (v.drop !== null) byMove.set(v.san, [...(byMove.get(v.san) ?? []), v]);
  const habit = [...byMove.values()]
    .filter((list) => list.length > 1 && lost(list) / list.length >= HABIT_DROP)
    // Two searches can differ by a few points. The engine's own move is not a mistake.
    .filter((list) => !list.some((v) => v.best && sameMove(v.fen, v.san, v.best)))
    .sort((a, b) => lost(b) - lost(a))[0];
  if (!habit) return null;
  return makeSpot(
    color,
    visits.map((v) => (habit.includes(v) ? { ...v, slip: true } : v)),
  );
}

/** What repeats in the first 12 moves, costliest first, without what is fixed already. */
export function openingMistakes(games: readonly DejaVuGame[], tests?: MoveTests): Spot[] {
  const repeated = findSpots(games, { ...SPOT_DEFAULTS, minGames: 2 }, tests).filter(
    (s) => s.slips > 1,
  );
  const known = new Set(repeated.flatMap((s) => s.positions.map((p) => p.key)));
  const habits = [...visitsByKey(games, INSIGHT_PLIES)].flatMap(
    ([key, { color, visits }]) => (known.has(key) ? null : habitSpot(color, visits)) ?? [],
  );
  return [...repeated, ...habits]
    .filter((s) => s.ply < INSIGHT_PLIES && s.status !== 'fixed')
    .sort(byCost);
}

/**
 * The spot behind a link to a drill: one of `spots`, or a habit, which Deja vu doesn't list.
 * Null when the position is in none of the games any more.
 */
export function spotAt(
  games: readonly DejaVuGame[],
  spots: readonly Spot[],
  key: string,
): Spot | null {
  const listed = spots.find((s) => s.key === key || s.positions.some((p) => p.key === key));
  if (listed && listed.slips > 1) return listed;
  const here = visitsByKey(games, INSIGHT_PLIES).get(key);
  return (here && habitSpot(here.color, here.visits)) ?? listed ?? null;
}
