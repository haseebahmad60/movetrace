import { MAX_PRACTICE_DONE, type PracticeTry } from './practice';
import { onCurrentScale, type Rating } from './rating';
import type { DrillState } from './spots';

/*
 * What a player reached in training besides the tries at their own mistakes, and how the
 * results of two devices become one (D-629, learn note 128). The browser and the server use
 * the same rules.
 *
 * The outcome is the same in any order, and merging the same results twice changes nothing.
 * So a device can send late, twice or after another one, and nobody has to decide which
 * device is right.
 */

/** A game from "Win it back" (D-525). */
export interface WonBack {
  /** When it was last won back. 0 when a closer look said that it never was a win. */
  at: number;
  /** At least once without a slip and without help. Then it is done. */
  clean: boolean;
}

interface Result {
  /** By "<color>|<position key>". */
  drills: DrillState;
  /** By game id. */
  winBacks: WonBack;
  /** Lichess puzzles, by their id there. */
  lichess: PracticeTry;
  /** "puzzles" is the level on own mistakes, "lichess" the one on Lichess puzzles. */
  ratings: Rating;
}
export type ResultKind = keyof Result;
/** Only what there is: a kind without results is left out. */
export type TrainingResults = { [K in ResultKind]?: Record<string, Result[K]> };

interface Rule<T> {
  merge: (a: T, b: T) => T;
  /** The newest stay when there are more than `most`. */
  at: (x: T) => number;
  most: number;
}

const latest = (a: number | null, b: number | null) => Math.max(a ?? 0, b ?? 0) || null;

/** The newer round says how many clean ones there are in a row. A finished drill stays finished. */
function mergeDrills(a: DrillState, b: DrillState): DrillState {
  const newer = (a.lastAt - b.lastAt || a.clean - b.clean) >= 0 ? a : b;
  return {
    clean: newer.clean,
    rounds: Math.max(a.rounds, b.rounds),
    firstAt: Math.min(a.firstAt ?? a.lastAt, b.firstAt ?? b.lastAt),
    lastAt: newer.lastAt,
    doneAt: latest(a.doneAt, b.doneAt),
  };
}

/** Never a win stays never a win: that is about the position, not about the player. */
const mergeWonBacks = (a: WonBack, b: WonBack): WonBack => ({
  at: a.at && b.at && Math.max(a.at, b.at),
  clean: a.clean || b.clean,
});

/** The last try counts. */
const mergeTries = (a: PracticeTry, b: PracticeTry): PracticeTry =>
  (a.at - b.at || Number(b.solved) - Number(a.solved)) >= 0 ? a : b;

/**
 * The rating with more puzzles behind it. Two ratings can't be added up. The other lines only
 * make sure that every device picks the same one.
 */
const mergeRatings = (a: Rating, b: Rating): Rating =>
  (Number(onCurrentScale(a)) - Number(onCurrentScale(b)) ||
    a.games - b.games ||
    a.rating - b.rating ||
    a.rd - b.rd ||
    a.vol - b.vol) >= 0
    ? a
    : b;

const RULES: { [K in ResultKind]: Rule<Result[K]> } = {
  drills: { merge: mergeDrills, at: (d) => d.lastAt, most: 5000 },
  winBacks: { merge: mergeWonBacks, at: (w) => w.at, most: 5000 },
  lichess: { merge: mergeTries, at: (t) => t.at, most: MAX_PRACTICE_DONE },
  ratings: { merge: mergeRatings, at: () => 0, most: 2 },
};
export const RESULT_KINDS = Object.keys(RULES) as ResultKind[];
export const mostResults = (kind: ResultKind) => RULES[kind].most;

function mergeKind<K extends ResultKind>(kind: K, a: TrainingResults, b: TrainingResults) {
  const { merge, at, most }: Rule<Result[K]> = RULES[kind];
  const all = new Map<string, Result[K]>(Object.entries(a[kind] ?? {}));
  for (const [key, value] of Object.entries<Result[K]>(b[kind] ?? {})) {
    const other = all.get(key);
    all.set(key, other ? merge(other, value) : value);
  }
  const entries = [...all];
  if (entries.length <= most) return Object.fromEntries(entries);
  return Object.fromEntries(entries.sort((x, y) => at(y[1]) - at(x[1])).slice(0, most));
}

export function mergeResults(a: TrainingResults, b: TrainingResults): TrainingResults {
  const merged = RESULT_KINDS.map((k) => [k, mergeKind(k, a, b)] as const);
  return Object.fromEntries(merged.filter(([, all]) => Object.keys(all).length));
}
