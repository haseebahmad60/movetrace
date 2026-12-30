import { firstRange, openRepeats, type RatingReport } from '@movetrace/core';
import { db } from './db';
import { fillKeyCache, loadDejaVu } from '../dejavu/dejavu';
import { loadDejaVuLists } from '../dejavu/dejavu-lists';
import { loadOpeningGames } from '../openings/openings';
import { loadOpeningMistakes, loadOpeningOverview } from '../openings/overview';
import { isWeakness, type Plan, type Week } from '../home/plan';
import { loadCarryOver, loadComparison, loadPlan, loadWeek } from '../home/priority';
import { sessionChoices, themeCounts } from '../puzzles/puzzle-queue';
import { oneRating, playedClasses, ratedGames } from '../progress/rating';
import { findRepeated } from '../dejavu/repeated';
import { loadPlayChanges } from '../progress/reports';
import { homeStamp, savedPlan, savePlan } from '../home/saved-plan';
import { loadSlippedGames } from '../win/slipped-wins';
import {
  listStats,
  loadGameRows,
  loadGameStats,
  type GameRow,
  type HomeNumbers,
} from '../progress/stats';

/*
 * The sums that read every analysis. They run in heavy.worker.ts, see heavy.ts. What a job
 * gives back is copied to the page, so it can't hold functions.
 */

/** The rest of the home page: everything that needs the engine's scores. */
export interface Numbers extends HomeNumbers {
  /** The newest analyzed games. */
  latest: GameRow[];
  /** The rating in the time control that the Progress page opens with. */
  rating: RatingReport | null;
}

const LATEST = 5;

async function loadNumbers(): Promise<Numbers> {
  const rows = await loadGameRows();
  const { accuracy, blundersPerGame, conversion } = listStats(rows);
  const games = rows.map((r) => r.game);
  const analyzed = new Set(rows.filter((r) => r.accuracy !== null).map((r) => r.game.id));
  const top = playedClasses(games, (id) => analyzed.has(id))[0];
  return {
    accuracy,
    blundersPerGame,
    conversion,
    latest: rows.filter((r) => r.accuracy !== null).slice(0, LATEST),
    rating: top ? oneRating(ratedGames(games), top.timeClass, firstRange(top.games)) : null,
  };
}

/** The training priority, kept for the next visit (D-323). */
async function planJob(): Promise<Plan | null> {
  const stamp = await homeStamp();
  const plan = await loadPlan();
  await savePlan(stamp, plan);
  // The puzzles are the next page for most players, and this is quick after the plan.
  await findRepeated();
  return plan;
}

/** The training sessions with their counts, and the priority behind the first two. */
async function sessionsJob() {
  const saved = await savedPlan();
  const plan = saved === undefined ? await planJob() : saved;
  const focus = plan && isWeakness(plan) ? plan.priority.insight.filter : null;
  return { plan, focus, ...(await sessionChoices(focus)) };
}

/** What the check of repeated moves still has to search, and in how many games (D-520). */
async function openRepeatsJob(): Promise<{ keys: string[]; games: number }> {
  const { games } = await loadDejaVu();
  // The games can be older than the last answers, which are saved without a word to anyone.
  const have = new Set(await db.positionEvals.toCollection().primaryKeys());
  return { keys: openRepeats(games).keys.filter((k) => !have.has(k)), games: games.length };
}

/** The explorer and the report per opening: the numbers of each game, and its first moves. */
async function openingsJob() {
  // Games that were just imported have no positions yet.
  await fillKeyCache();
  const [stats, games] = await Promise.all([loadGameStats(), loadOpeningGames()]);
  return { stats, games };
}

export const JOBS = {
  numbers: loadNumbers,
  plan: planJob,
  week: (): Promise<Week> => loadWeek(),
  comparison: loadComparison,
  carryOver: loadCarryOver,
  stats: loadGameStats,
  playChanges: loadPlayChanges,
  repeated: findRepeated,
  sessions: sessionsJob,
  themes: themeCounts,
  dejaVu: loadDejaVuLists,
  openRepeats: openRepeatsJob,
  openings: openingsJob,
  openingOverview: loadOpeningOverview,
  openingMistakes: loadOpeningMistakes,
  slippedGames: loadSlippedGames,
};

export type Job = keyof typeof JOBS;
export type JobInput<J extends Job> = Parameters<(typeof JOBS)[J]>;
export type JobResult<J extends Job> = Awaited<ReturnType<(typeof JOBS)[J]>>;

/** Runs a job by its name. */
export const runJob = (job: Job, input: unknown[]): Promise<unknown> =>
  (JOBS[job] as (...input: unknown[]) => Promise<unknown>)(...input);
