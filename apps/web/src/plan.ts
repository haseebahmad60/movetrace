import {
  FOCUS_LENGTH,
  filterToParams,
  type Priority,
  type WeaknessTrend,
  type WeekSummary,
} from '@movetrace/core';
import type { StoredMistake } from './db';
import { hrefFor } from './nav';

/*
 * What the home page shows of the training priority. The sums behind it are in priority.ts,
 * which loads later, so they don't hold up the first screen (D-276).
 */

export interface WeaknessPlan {
  priority: Extract<Priority, { kind: 'weakness' }>;
  /** The position to start with. */
  first: StoredMistake;
  /** Puzzles of this kind tried today; at FOCUS_LENGTH the day's work on it is done. */
  today: number;
  /** Every try at this kind of mistake. */
  tries: number;
  /** When the first one was, or null when it was never practiced enough. */
  since: number | null;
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

export const doneToday = (p: Plan) => isWeakness(p) && p.today >= FOCUS_LENGTH;

export interface Week {
  summary: WeekSummary;
  /** The weakness that became clearly rarer between the older and newer half of your games. */
  improved: { label: string; unit: string; trend: WeaknessTrend } | null;
}
