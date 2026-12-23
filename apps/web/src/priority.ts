import { useEffect, useState } from 'react';
import {
  carryOver,
  compareWeaknesses,
  FOCUS_LENGTH,
  findSpots,
  filterToParams,
  matchesFilter,
  mistakeInsights,
  onePerPosition,
  pickPriority,
  SPOT_DEFAULTS,
  weaknessTrend,
  WEAKNESSES,
  weekSummary,
  type CarryOver,
  type GameFacts,
  type MistakeFilter,
  type Priority,
  type Spot,
  type WeaknessTrend,
  type WeekSummary,
} from '@movetrace/core';
import { db, type PuzzleAttempt, type StoredMistake } from './db';
import { loadDejaVu, useDataGeneration, type DejaVuData } from './dejavu';
import { drillOf, loadDrills, type Drills } from './drills';
import { reportError } from './errors';
import { loadGameFacts, tagTactics } from './facts';
import { loadMoveTests } from './move-tests';
import { hrefFor } from './nav';
import { scopedMistakes } from './scope';
import { skippedPuzzles } from './skips';
import { nextPuzzle } from './stats';

/*
 * The training priority (D-251), "Your week" (D-252) and whether practice carries over
 * (D-253): the browser side of priority.ts and week.ts in core.
 */

/** Tries at one kind of mistake before a "since you practiced" comparison makes sense. */
const MIN_TRIES = 5;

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

const startOfToday = (now: number) => new Date(now).setHours(0, 0, 0, 0);

/**
 * Spots from two games on: a mistake made twice is already a repeated one. The home page asks
 * twice (advice and week), and finding them takes a second with thousands of games, so the
 * answer is kept for as long as deja vu keeps the same games and the engine has answered
 * nothing new about nearby positions (D-241). New answers are saved last.
 */
const spotCache = new WeakMap<DejaVuData['games'], { newest: string | undefined; spots: Spot[] }>();
async function spotsOf({ games }: Pick<DejaVuData, 'games'>): Promise<Spot[]> {
  const tests = await loadMoveTests();
  const newest = [...tests.keys()].at(-1);
  const kept = spotCache.get(games);
  if (kept && kept.newest === newest) return kept.spots;
  const spots = findSpots(games, { ...SPOT_DEFAULTS, minGames: 2 }, tests);
  spotCache.set(games, { newest, spots });
  return spots;
}

/** A finished drill rests its mistake until it comes back in a newer game. */
const restingSpot = (drills: Drills) => (spot: Spot) => {
  const doneAt = drillOf(drills, spot)?.doneAt;
  return !!doneAt && spot.visits.at(-1)!.playedAt < doneAt;
};

/** The games' facts with their tactics named. The first time this takes some seconds. */
async function taggedFacts(): Promise<GameFacts[]> {
  const data = await loadGameFacts();
  if (!data.untagged.length) return data.games;
  await tagTactics(data.untagged);
  return (await loadGameFacts()).games;
}

function practiceOf(
  mistakes: readonly StoredMistake[],
  attempts: readonly PuzzleAttempt[],
  filter: MistakeFilter,
) {
  const ids = new Set(mistakes.filter((m) => matchesFilter(m, filter)).map((m) => m.id));
  return attempts
    .filter((a) => ids.has(a.puzzleId))
    .map((a) => a.attemptedAt)
    .sort((a, b) => a - b);
}

/**
 * The one thing to work on now, with everything the home page says about it. Null when
 * nothing stands out. Reads deja vu, so the position keys are filled first.
 */
export async function loadPlan(now = Date.now()): Promise<Plan | null> {
  const dejaVu = await loadDejaVu();
  const [facts, mistakes, attempts, reviews, drills, skipped] = await Promise.all([
    taggedFacts(),
    scopedMistakes(),
    db.attempts.toArray(),
    db.reviews.toArray(),
    loadDrills(),
    skippedPuzzles(now),
  ]);
  const newest = [...dejaVu.games]
    .filter((g) => g.win)
    .sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0))
    .map((g) => g.id);
  const priority = pickPriority(
    mistakeInsights(mistakes, facts),
    await spotsOf(dejaVu),
    newest,
    restingSpot(drills),
  );
  if (!priority) return null;
  if (priority.kind === 'repeat') return { priority };

  const { id, filter } = priority.insight;
  const matching = mistakes.filter((m) => matchesFilter(m, filter));
  const reviewed = new Map(reviews.map((r) => [r.puzzleId, r]));
  const first =
    nextPuzzle(onePerPosition(matching, reviewed), reviewed, skipped, now) ??
    matching.reduce((a, b) => (b.drop > a.drop ? b : a));
  const tries = practiceOf(mistakes, attempts, filter);
  const since = tries.length >= MIN_TRIES ? tries[0]! : null;
  return {
    priority,
    first,
    today: tries.filter((t) => t >= startOfToday(now)).length,
    tries: tries.length,
    since,
    trend: weaknessTrend(facts, id, since ?? middleOf(facts)),
  };
}

/** The date that splits these games into an older and a newer half. */
function middleOf(facts: readonly GameFacts[]): number {
  const dates = facts.map((g) => g.playedAt).sort((a, b) => a - b);
  return dates[Math.floor((dates.length - 1) / 2)] ?? 0;
}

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

export async function loadWeek(now = Date.now()): Promise<Week> {
  const dejaVu = await loadDejaVu();
  const [facts, attempts] = await Promise.all([taggedFacts(), db.attempts.toArray()]);
  const summary = weekSummary({
    games: dejaVu.games.map((g) => ({
      id: g.id,
      playedAt: g.playedAt ?? 0,
      result: g.result,
      analyzed: !!g.win,
    })),
    attempts,
    spots: await spotsOf(dejaVu),
    now,
  });
  const middle = middleOf(facts);
  const best = WEAKNESSES.map((w) => ({
    label: w.label,
    unit: w.unit,
    trend: weaknessTrend(facts, w.id, middle),
  }))
    .filter((x) => x.trend.verdict === 'better')
    .sort((a, b) => b.trend.strength - a.trend.strength)[0];
  return { summary, improved: best ?? null };
}

/** Whether practiced mistakes go better in later games than mistakes left alone. */
export async function loadCarryOver(): Promise<CarryOver> {
  const [dejaVu, attempts, drills] = await Promise.all([
    loadDejaVu(),
    db.attempts.toArray(),
    loadDrills(),
  ]);
  const firstTry = new Map<string, number>();
  for (const a of attempts)
    firstTry.set(a.puzzleId, Math.min(a.attemptedAt, firstTry.get(a.puzzleId) ?? Infinity));
  return carryOver(await spotsOf(dejaVu), (spot) => {
    const drill = drillOf(drills, spot);
    const at = Math.min(
      drill ? (drill.firstAt ?? drill.lastAt) : Infinity,
      ...spot.visits.map((v) => firstTry.get(`${v.gameId}:${v.ply}`) ?? Infinity),
    );
    return at === Infinity ? null : at;
  });
}

/** Both players of the compared games, for the table on the Mistakes page. */
export async function loadComparison() {
  const facts = await taggedFacts();
  return {
    rows: compareWeaknesses(facts),
    insights: mistakeInsights(await scopedMistakes(), facts),
  };
}

/**
 * Loads one of the reports above and loads it again when games or mistakes change. Not a
 * live query, because these save what they worked out (position keys, tactics).
 */
export function useReport<T>(load: () => Promise<T>, where: string): T | undefined {
  const [data, setData] = useState<T | undefined>(undefined);
  const generation = useDataGeneration();
  const loaded = data !== undefined;
  useEffect(() => {
    let cancelled = false;
    // After the first load, wait a moment: an analysis changes mistakes game after game.
    const timer = setTimeout(
      () =>
        load().then(
          (d) => !cancelled && setData(d),
          (err: unknown) => reportError(err, where),
        ),
      loaded ? 1_000 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `loaded` is left out on purpose: the first result must not trigger a second load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generation, load, where]);
  return data;
}
