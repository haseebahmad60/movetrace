import {
  FOCUS_LENGTH,
  filterToParams,
  freshness,
  matchesFilter,
  onePerPosition,
  type MistakeFilter,
  type Priority,
  type WeaknessTrend,
  type WeekSummary,
} from '@movetrace/core';
import { db, type StoredMistake } from '../data/db';
import { hrefFor } from '../ui/nav';
import { scopedGameIdsNewestFirst, scopedMistakes } from '../data/scope';
import { skippedPuzzles } from '../puzzles/skips';
import { nextPuzzle } from '../progress/stats';

/*
 * What the home page shows of the training priority. The sums behind it are in priority.ts,
 * which loads later, so they don't hold up the first screen (D-276).
 */

/** How far the player got with one kind of mistake. */
export interface Practice {
  /** The position to start with. */
  first: StoredMistake;
  /** Puzzles of this kind tried today; at FOCUS_LENGTH the day's work on it is done. */
  today: number;
  /** Every try at this kind of mistake. */
  tries: number;
  /** When the first one was, or null when it was never practiced enough. */
  since: number | null;
}

export interface WeaknessPlan extends Practice {
  priority: Extract<Priority, { kind: 'weakness' }>;
  trend: WeaknessTrend;
}

export interface RepeatPlan {
  priority: Extract<Priority, { kind: 'repeat' }>;
}

export type Plan = WeaknessPlan | RepeatPlan;
export const isWeakness = (p: Plan): p is WeaknessPlan => p.priority.kind === 'weakness';

/** The address of the exercise of a priority: a short puzzle set, or the drill of one position. */
export function planHref(p: Plan): string {
  if (!isWeakness(p)) return hrefFor('dejavu', { drill: p.priority.spot.key });
  const params = filterToParams(p.priority.insight.filter);
  return hrefFor('puzzles', { session: 'focus', ...params, first: p.first.id });
}

/** Tries at one kind of mistake before a "since you practiced" comparison makes sense. */
const MIN_TRIES = 5;

/** The practice of the mistakes a filter picks. Null when there is none of them. */
export async function loadPractice(filter: MistakeFilter, now: number): Promise<Practice | null> {
  const [all, attempts, reviews, skipped, gameIds] = await Promise.all([
    scopedMistakes(),
    db.attempts.toArray(),
    db.reviews.toArray(),
    skippedPuzzles(now),
    scopedGameIdsNewestFirst(),
  ]);
  const mistakes = all.filter((m) => matchesFilter(m, filter));
  if (!mistakes.length) return null;
  const reviewed = new Map(reviews.map((r) => [r.puzzleId, r]));
  const ids = new Set(mistakes.map((m) => m.id));
  const tries = attempts
    .filter((a) => ids.has(a.puzzleId))
    .map((a) => a.attemptedAt)
    .sort((a, b) => a - b);
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  return {
    first:
      nextPuzzle(
        onePerPosition(mistakes, reviewed),
        reviewed,
        skipped,
        now,
        freshness(all, gameIds),
      ) ?? mistakes.reduce((a, b) => (b.drop > a.drop ? b : a)),
    today: tries.filter((t) => t >= midnight).length,
    tries: tries.length,
    since: tries.length >= MIN_TRIES ? tries[0]! : null,
  };
}

export const doneToday = (p: Plan) => isWeakness(p) && p.today >= FOCUS_LENGTH;

export interface Week {
  summary: WeekSummary;
  /** The weakness that became clearly rarer between the older and newer half of your games. */
  improved: { label: string; unit: string; trend: WeaknessTrend } | null;
}
