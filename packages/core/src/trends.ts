import type { Color } from './eval';
import type { GameResult, TimeClass } from './game';
import { MOTIFS, type Motif } from './motifs';

/*
 * Is the player getting better? (decision D-042)
 *
 * Rules that keep the answer honest:
 * - Compare like with like: one time control at a time, and only games analyzed at the
 *   same engine depth (accuracy depends on the depth).
 * - Compare the last N games with the N before them, and say "better" or "worse" only
 *   when the difference is bigger than the noise: more than twice the standard error of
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
}

export type Verdict = 'better' | 'worse' | 'no clear change' | 'not enough games';

export interface Comparison {
  recent: number | null;
  previous: number | null;
  recentN: number;
  previousN: number;
  verdict: Verdict;
}

export const WINDOW = 10;

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
function variance(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
}
const round1 = (x: number) => Math.round(x * 10) / 10;

/**
 * Compares two groups of numbers. `higherIsBetter` says which way is good.
 * The verdict needs `minN` values in each group and a difference above twice its
 * standard error.
 */
export function compare(
  recent: number[],
  previous: number[],
  higherIsBetter: boolean,
  minN = WINDOW,
): Comparison {
  const out: Comparison = {
    recent: recent.length ? round1(mean(recent)) : null,
    previous: previous.length ? round1(mean(previous)) : null,
    recentN: recent.length,
    previousN: previous.length,
    verdict: 'not enough games',
  };
  if (recent.length < minN || previous.length < minN) return out;
  const diff = mean(recent) - mean(previous);
  const se = Math.sqrt(variance(recent) / recent.length + variance(previous) / previous.length);
  // With no spread at all, any difference is real; with spread, it must beat the noise.
  const clear = se === 0 ? diff !== 0 : Math.abs(diff) > 2 * se;
  if (!clear) out.verdict = 'no clear change';
  else out.verdict = diff > 0 === higherIsBetter ? 'better' : 'worse';
  return out;
}

/** The depth most of the analyzed games used; comparisons keep only those games. */
export function mainDepth(games: GameStat[]): number | null {
  const counts = new Map<number, number>();
  for (const g of games) if (g.depth !== null) counts.set(g.depth, (counts.get(g.depth) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const points = (r: GameResult) => (r === 'win' ? 100 : r === 'draw' ? 50 : 0);

export interface MotifTrend {
  motif: Motif;
  /** Times per 10 games, recent and previous. */
  recentPer10: number;
  previousPer10: number;
  comparison: Comparison;
}

export interface ImprovementReport {
  timeClass: TimeClass;
  depth: number | null;
  /** Analyzed games of this time control at that depth. */
  games: number;
  /** Analyzed at another depth, left out of the comparisons. */
  otherDepth: number;
  accuracy: Comparison;
  blundersPerGame: Comparison;
  errorsPerGame: Comparison;
  score: Comparison;
  /** The last WINDOW games against every game before them. */
  accuracyVsHistory: Comparison;
  /** Motifs seen at least 3 times, oldest data excluded. Lower is better. */
  motifs: MotifTrend[];
  /** Blocks of WINDOW games, oldest first, for the charts. */
  series: { from: number; to: number; accuracy: number; blundersPerGame: number }[];
}

/**
 * The improvement report for one time control. `games` can be every game; the function
 * keeps the analyzed games of `timeClass` at the most common depth, newest first.
 */
export function improvementReport(
  all: GameStat[],
  timeClass: TimeClass,
  window = WINDOW,
): ImprovementReport {
  const analyzed = all.filter((g) => g.timeClass === timeClass && g.accuracy !== null);
  const depth = mainDepth(analyzed);
  const games = analyzed.filter((g) => g.depth === depth).sort((a, b) => b.playedAt - a.playedAt);
  const recent = games.slice(0, window);
  const previous = games.slice(window, window * 2);
  const older = games.slice(window);

  const pick = (list: GameStat[], f: (g: GameStat) => number) => list.map(f);
  const motifs: MotifTrend[] = [];
  for (const motif of MOTIFS) {
    const per = (g: GameStat) => g.motifs.filter((m) => m === motif).length;
    const total = [...recent, ...previous].reduce((s, g) => s + per(g), 0);
    if (total < 3) continue;
    const comparison = compare(pick(recent, per), pick(previous, per), false, window);
    motifs.push({
      motif,
      recentPer10: recent.length ? round1((comparison.recent ?? 0) * 10) : 0,
      previousPer10: previous.length ? round1((comparison.previous ?? 0) * 10) : 0,
      comparison,
    });
  }

  const chronological = [...games].reverse();
  const series: ImprovementReport['series'] = [];
  for (let i = 0; i + window <= chronological.length; i += window) {
    const block = chronological.slice(i, i + window);
    series.push({
      from: block[0]!.playedAt,
      to: block.at(-1)!.playedAt,
      accuracy: round1(mean(block.map((g) => g.accuracy!))),
      blundersPerGame: round1(mean(block.map((g) => g.blunders))),
    });
  }

  return {
    timeClass,
    depth,
    games: games.length,
    otherDepth: analyzed.length - games.length,
    accuracy: compare(
      pick(recent, (g) => g.accuracy!),
      pick(previous, (g) => g.accuracy!),
      true,
      window,
    ),
    blundersPerGame: compare(
      pick(recent, (g) => g.blunders),
      pick(previous, (g) => g.blunders),
      false,
      window,
    ),
    errorsPerGame: compare(
      pick(recent, (g) => g.errors),
      pick(previous, (g) => g.errors),
      false,
      window,
    ),
    score: compare(
      pick(recent, (g) => points(g.result)),
      pick(previous, (g) => points(g.result)),
      true,
      window,
    ),
    accuracyVsHistory: compare(
      pick(recent, (g) => g.accuracy!),
      pick(older, (g) => g.accuracy!),
      true,
      window,
    ),
    motifs,
    series,
  };
}

/** Time controls with analyzed games, most games first. */
export function timeClassesByGames(all: GameStat[]): { timeClass: TimeClass; games: number }[] {
  const counts = new Map<TimeClass, number>();
  for (const g of all)
    if (g.accuracy !== null) counts.set(g.timeClass, (counts.get(g.timeClass) ?? 0) + 1);
  return [...counts]
    .map(([timeClass, games]) => ({ timeClass, games }))
    .sort((a, b) => b.games - a.games);
}
