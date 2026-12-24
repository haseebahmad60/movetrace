import type { Color } from './eval';
import type { GameResult, TimeClass } from './game';
import type { Motif } from './motifs';

/*
 * Do the moves get better? (decision D-042). Whether the player does is a question for the
 * rating (rating-trend.ts, D-390): accuracy says too little about it.
 *
 * Rules that keep the answer honest:
 * - Compare like with like: one time control at a time, and only games analyzed at the
 *   same engine depth (accuracy depends on the depth).
 * - Compare the last N games with the N before them, and say "better" or "worse" only
 *   when the difference is bigger than the noise: more than CHANGE_SE standard errors of
 *   the difference (a Welch-style check). Otherwise "no clear change".
 * - Below N games in either group, say "not enough games" instead of a number to trust.
 */

/** One analyzed or imported game, reduced to what the reports need. */
export interface GameStat {
  id: string;
  playedAt: number;
  timeClass: TimeClass;
  color: Color;
  result: GameResult;
  /** Null when the game isn't analyzed. */
  accuracy: number | null;
  /** Engine depth of the analysis, null when not analyzed. */
  depth: number | null;
  blunders: number;
  /** All errors the classifier found: blunders, mistakes and missed wins. */
  errors: number;
  /** One entry per mistake that had this motif. */
  motifs: Motif[];
  opening: string | null;
  /** The opening with its variation, from Chess.com's link (D-056). Optional for old callers. */
  variation?: string | null;
  playerRating?: number | null;
  opponentRating?: number | null;
  /** The ply (0-based) of the player's first error, null when there was none or no analysis. */
  firstErrorPly?: number | null;
}

export type Verdict = 'better' | 'worse' | 'no clear change' | 'not enough games';

export interface Comparison {
  recent: number | null;
  previous: number | null;
  recentN: number;
  previousN: number;
  /** A difference up to this is the usual swing between games. Null when it is unknown. */
  swing: number | null;
  verdict: Verdict;
}

/** Games on each side of the comparison (D-110). It was 10, which swings too much. */
export const WINDOW = 20;
/** How many of the last games the player can look at. All games is the other choice (null). */
export const RANGES = [20, 50, 100, 200] as const;
/** The range to start with: the longest up to this one that the games fill. */
const FIRST_RANGE = 100;

export function firstRange(games: number): number | null {
  return RANGES.findLast((r) => r <= FIRST_RANGE && r < games) ?? null;
}

/** With fewer than two full windows, two halves of at least this many games still compare. */
export const MIN_WINDOW = 10;

/**
 * The window for `games` analyzed games: the wanted one, half of what there is, or 0. Null
 * wants all games, so the newer half against the older one.
 */
export function windowFor(games: number, wanted: number | null = WINDOW): number {
  const window = Math.min(wanted ?? Infinity, Math.floor(games / 2));
  return window >= MIN_WINDOW ? window : 0;
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
function variance(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
}
const round1 = (x: number) => Math.round(x * 10) / 10;

/**
 * A change is called better or worse only beyond this many standard errors (D-391). The page
 * compares about ten things at once, and with 2.5 something always seems to have changed: on
 * real games in shuffled order, where nothing can have changed, 1 view in 7 still said
 * "clearly". With 3 it is fewer than 1 in 20 (learn note 85).
 */
export const CHANGE_SE = 3;

/**
 * Compares two groups of numbers. `higherIsBetter` says which way is good.
 * The verdict needs `minN` values in each group and a difference beyond the usual swing.
 */
export function compare(
  recent: number[],
  previous: number[],
  higherIsBetter: boolean,
  minN = MIN_WINDOW,
): Comparison {
  const out: Comparison = {
    recent: recent.length ? round1(mean(recent)) : null,
    previous: previous.length ? round1(mean(previous)) : null,
    recentN: recent.length,
    previousN: previous.length,
    swing: null,
    verdict: 'not enough games',
  };
  if (recent.length < minN || previous.length < minN) return out;
  const diff = mean(recent) - mean(previous);
  const se = Math.sqrt(variance(recent) / recent.length + variance(previous) / previous.length);
  out.swing = round1(CHANGE_SE * se);
  // With no spread at all, any difference is real; with spread, it must beat the noise.
  const clear = se === 0 ? diff !== 0 : Math.abs(diff) > CHANGE_SE * se;
  if (!clear) out.verdict = 'no clear change';
  else out.verdict = diff > 0 === higherIsBetter ? 'better' : 'worse';
  return out;
}

/** The depth most of the analyzed games used; comparisons keep only those games. */
export function mainDepth(games: readonly { depth: number | null }[]): number | null {
  const counts = new Map<number, number>();
  for (const g of games) if (g.depth !== null) counts.set(g.depth, (counts.get(g.depth) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** One game on the charts, with the average of the games up to and including it. */
export interface TrendPoint {
  id: string;
  playedAt: number;
  accuracy: number;
  blunders: number;
  /** Null for the first games, until a full average fits. */
  averageAccuracy: number | null;
  averageBlunders: number | null;
}

export interface ImprovementReport {
  timeClass: TimeClass;
  depth: number | null;
  /** Analyzed games of this time control at that depth. */
  games: number;
  /** Games on each side of the comparison. 0: too few games to compare. */
  window: number;
  /** Games in each moving average of `series`. */
  rolling: number;
  /** Analyzed at another depth, left out of the comparisons. */
  otherDepth: number;
  accuracy: Comparison;
  blundersPerGame: Comparison;
  /** Every game, oldest first, for the charts. */
  series: TrendPoint[];
}

/** The moving average for players with too few games to compare. */
const ROLLING_MIN = 5;

/**
 * The improvement report for one time control. `games` can be every game; the function
 * keeps the analyzed games of `timeClass` at the most common depth, newest first. `wanted`
 * is the window to use when there are enough games for it (see windowFor).
 */
export function improvementReport(
  all: GameStat[],
  timeClass: TimeClass,
  wanted: number | null = WINDOW,
): ImprovementReport {
  const analyzed = all.filter((g) => g.timeClass === timeClass && g.accuracy !== null);
  const depth = mainDepth(analyzed);
  const games = analyzed.filter((g) => g.depth === depth).sort((a, b) => b.playedAt - a.playedAt);
  const window = windowFor(games.length, wanted);
  // Too few games to compare: "recent" is all of them, and there is nothing before.
  const recent = games.slice(0, window || games.length);
  const previous = games.slice(recent.length, window * 2);

  const pick = (list: GameStat[], f: (g: GameStat) => number) => list.map(f);
  const chronological = [...games].reverse();
  const rolling = Math.min(window || ROLLING_MIN, WINDOW);
  const series: TrendPoint[] = chronological.map((g, i) => {
    const block = i + 1 >= rolling ? chronological.slice(i + 1 - rolling, i + 1) : null;
    return {
      id: g.id,
      playedAt: g.playedAt,
      accuracy: g.accuracy!,
      blunders: g.blunders,
      averageAccuracy: block && round1(mean(block.map((x) => x.accuracy!))),
      averageBlunders: block && round1(mean(block.map((x) => x.blunders))),
    };
  });

  return {
    timeClass,
    depth,
    games: games.length,
    window,
    rolling,
    otherDepth: analyzed.length - games.length,
    accuracy: compare(
      pick(recent, (g) => g.accuracy!),
      pick(previous, (g) => g.accuracy!),
      true,
    ),
    blundersPerGame: compare(
      pick(recent, (g) => g.blunders),
      pick(previous, (g) => g.blunders),
      false,
    ),
    series,
  };
}
