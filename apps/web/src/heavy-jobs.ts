import {
  improvementReport,
  timeClassesByGames,
  type Comparison,
  type TimeClass,
} from '@movetrace/core';
import type { Plan, Week } from './plan';
import { loadCarryOver, loadComparison, loadPlan, loadWeek } from './priority';
import { homeStamp, savePlan } from './saved-plan';
import { loadGameStats, loadOverview, type GameRow, type HomeNumbers } from './stats';

/*
 * The sums that read every analysis. They run in heavy.worker.ts, see heavy.ts. What a job
 * gives back is copied to the page, so it can't hold functions.
 */

/** The rest of the home page: everything that needs the engine's scores. */
export interface Numbers extends HomeNumbers {
  /** The newest analyzed games. */
  latest: GameRow[];
  /** The accuracy trend in the most played time control. */
  trend: { timeClass: TimeClass; games: number; accuracy: Comparison } | null;
}

const LATEST = 5;

async function loadNumbers(): Promise<Numbers> {
  const { accuracy, blundersPerGame, conversion, rows } = await loadOverview();
  const stats = await loadGameStats();
  const top = timeClassesByGames(stats)[0];
  const report = top && improvementReport(stats, top.timeClass);
  return {
    accuracy,
    blundersPerGame,
    conversion,
    latest: rows.filter((r) => r.accuracy !== null).slice(0, LATEST),
    trend: report
      ? { timeClass: top.timeClass, games: report.games, accuracy: report.accuracy }
      : null,
  };
}

/** The training priority, kept for the next visit (D-323). */
async function planJob(): Promise<Plan | null> {
  const stamp = await homeStamp();
  const plan = await loadPlan();
  await savePlan(stamp, plan);
  return plan;
}

export const JOBS = {
  numbers: loadNumbers,
  plan: planJob,
  week: (): Promise<Week> => loadWeek(),
  comparison: loadComparison,
  carryOver: loadCarryOver,
};

export type Job = keyof typeof JOBS;
export type JobResult<J extends Job> = Awaited<ReturnType<(typeof JOBS)[J]>>;
