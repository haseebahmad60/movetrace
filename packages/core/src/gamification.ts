import type { MistakeKind } from './classify';

/**
 * Gamification: XP, levels, daily goal, streaks and achievements.
 *
 * Nothing here is stored. Everything is computed from the puzzle attempts log (which
 * already syncs), the review states and the number of analyzed games. One source of
 * truth, so the numbers can't drift from what the player actually did (decision D-029).
 */

export interface AttemptLike {
  puzzleId: string;
  solved: boolean;
  attemptedAt: number;
  /**
   * Player moves completed in this attempt (D-057). Missing on attempts saved before it
   * and on attempts restored from older backups; then the puzzle's length is used.
   */
  moves?: number;
  /**
   * The puzzle as it was when the attempt was made (D-074): its kind and its length
   * (maxPuzzleMoves). Stamped on every attempt since Dec 17, 2026, and on older attempts
   * while their mistake still existed (database version 7), so XP never depends on the
   * puzzle table, which changes with each reanalysis.
   */
  kind?: MistakeKind;
  length?: number;
  /** A hint or the second try was used (D-055). Since D-074; missing on older attempts. */
  usedHelp?: boolean;
  /** The puzzle's difficulty when it was tried, on the D-058 scale. Since D-074. */
  puzzleRating?: number;
}

/**
 * What XP needs to know about an attempt's puzzle (D-074): what the attempt itself
 * recorded first, then the puzzle as it is now, then a one-move mistake. Only the
 * fields the attempt lacks come from the later sources.
 */
export function attemptInfo(
  a: Pick<AttemptLike, 'kind' | 'length'>,
  current: PuzzleInfo | undefined,
): PuzzleInfo {
  const now = current ?? FALLBACK;
  return { kind: a.kind ?? now.kind, moves: a.length ?? now.moves };
}

/**
 * How many moves an attempt counts for: what the player completed when that was saved,
 * otherwise the puzzle's length (maxPuzzleMoves), never below 1.
 */
export function attemptMoves(a: Pick<AttemptLike, 'moves'>, info: PuzzleInfo): number {
  return Math.max(1, a.moves ?? info.moves);
}

/** What XP needs to know about a puzzle. `moves` is maxPuzzleMoves of its mistake. */
export interface PuzzleInfo {
  kind: MistakeKind;
  moves: number;
}

export const XP_BY_KIND: Record<MistakeKind, number> = {
  mistake: 10,
  blunder: 15,
  missed_win: 20,
};
export const XP_PER_EXTRA_MOVE = 5;
export const FAILED_XP = 1;
export const DAILY_GOALS = [3, 5, 10, 20] as const;
export const DEFAULT_DAILY_GOAL = 5;

/**
 * XP for one attempt. A solve earns the kind's base XP plus 5 per extra move of a
 * multi-move line, doubled when it was the first ever try at that puzzle.
 * A failed try earns 1 XP for showing up.
 */
export function attemptXp(solved: boolean, info: PuzzleInfo, firstTry: boolean): number {
  if (!solved) return FAILED_XP;
  const base = XP_BY_KIND[info.kind] + XP_PER_EXTRA_MOVE * Math.max(0, info.moves - 1);
  return firstTry ? base * 2 : base;
}

/** Total XP needed to reach `level`. Level 1 is 0, level 2 is 100, level 3 is 300, ... */
export function xpForLevel(level: number): number {
  return 50 * level * (level - 1);
}

export interface Level {
  level: number;
  /** XP earned since the start of this level. */
  into: number;
  /** XP this level takes from start to end. */
  span: number;
}

/** Each level takes 100 XP more than the one before: 100, 200, 300, ... */
export function levelOf(xp: number): Level {
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level++;
  const start = xpForLevel(level);
  return { level, into: xp - start, span: xpForLevel(level + 1) - start };
}

/**
 * The local calendar day of a timestamp, as "YYYY-MM-DD".
 * `offsetMinutes` is what `new Date().getTimezoneOffset()` returns: UTC minus local time,
 * so -300 in Pakistan (UTC+5). Shifting by it and reading the UTC fields gives the local
 * date without depending on the machine running the tests (decision D-030).
 */
export function dayKey(ms: number, offsetMinutes: number): string {
  return new Date(ms - offsetMinutes * 60_000).toISOString().slice(0, 10);
}

/** The day before a "YYYY-MM-DD" key. */
export function previousDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export interface Streak {
  /** Days in a row, ending today or yesterday, with the goal met. */
  current: number;
  best: number;
  /** Whether today's goal is already met. Until midnight, a missing today doesn't break the streak. */
  todayDone: boolean;
}

/**
 * Counts days in a row with at least `goal` puzzles solved.
 * Today counts if it's done. If it isn't done yet, the streak still runs up to yesterday:
 * the player has until midnight.
 */
export function streakOf(solvedPerDay: Map<string, number>, goal: number, today: string): Streak {
  const met = (day: string) => (solvedPerDay.get(day) ?? 0) >= goal;
  const todayDone = met(today);
  let current = 0;
  for (let day = todayDone ? today : previousDay(today); met(day); day = previousDay(day))
    current++;

  let best = 0;
  for (const day of [...solvedPerDay.keys()].sort()) {
    if (!met(day)) continue;
    // Only start counting at the first day of a run, so each run is walked once.
    if (met(previousDay(day))) continue;
    let run = 0;
    for (let d = day; met(d); d = nextDay(d)) run++;
    best = Math.max(best, run);
  }
  return { current, best: Math.max(best, current), todayDone };
}

function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  earned: boolean;
  /** How far along, for locked ones: current value and the target. */
  progress: { value: number; target: number };
}

export interface AchievementStats {
  solved: number;
  retired: number;
  bestStreak: number;
  /** Longest run of solved attempts in a row. */
  bestRun: number;
  /** Most moves in one solved puzzle line. */
  longestLine: number;
  gamesAnalyzed: number;
  /** Different games with at least one solved puzzle. */
  gamesTrained: number;
}

type Rule = [
  id: string,
  title: string,
  description: string,
  stat: keyof AchievementStats,
  target: number,
];

/** Every badge is one stat reaching one target, so adding a badge is adding one line. */
const RULES: Rule[] = [
  ['first-solve', 'First step', 'Solve your first puzzle.', 'solved', 1],
  ['solve-10', 'Warming up', 'Solve 10 puzzles.', 'solved', 10],
  ['solve-100', 'Pattern hunter', 'Solve 100 puzzles.', 'solved', 100],
  ['solve-500', 'Relentless', 'Solve 500 puzzles.', 'solved', 500],
  ['retire-1', 'Lesson learned', 'Retire a puzzle by solving it 4 times in a row.', 'retired', 1],
  ['retire-10', 'Old habits, gone', 'Retire 10 puzzles.', 'retired', 10],
  ['streak-3', 'Three days', 'Meet your daily goal 3 days in a row.', 'bestStreak', 3],
  ['streak-7', 'A full week', 'Meet your daily goal 7 days in a row.', 'bestStreak', 7],
  ['streak-30', 'A month of work', 'Meet your daily goal 30 days in a row.', 'bestStreak', 30],
  ['run-10', 'Sharp', 'Solve 10 puzzles in a row without a miss.', 'bestRun', 10],
  ['line-3', 'Converter', 'Solve a 3-move puzzle.', 'longestLine', 3],
  ['games-10', 'Review ten', 'Solve puzzles from 10 different games.', 'gamesTrained', 10],
  ['analyze-100', 'Know thyself', 'Analyze 100 games.', 'gamesAnalyzed', 100],
];

export function achievementsOf(stats: AchievementStats): Achievement[] {
  return RULES.map(([id, title, description, stat, target]) => ({
    id,
    title,
    description,
    earned: stats[stat] >= target,
    progress: { value: Math.min(stats[stat], target), target },
  }));
}

export interface ProgressInput {
  attempts: AttemptLike[];
  /**
   * Kind and line length of each puzzle, by id, for attempts that didn't record them.
   * Attempts at unknown puzzles count as one-move mistakes (10 XP).
   */
  puzzleInfo: (puzzleId: string) => PuzzleInfo | undefined;
  /** How many puzzles are retired (review states with retired = true). */
  retired: number;
  gamesAnalyzed: number;
  goal: number;
  now: number;
  offsetMinutes: number;
}

export interface Progress {
  xp: number;
  level: Level;
  today: { day: string; solved: number; goal: number };
  streak: Streak;
  achievements: Achievement[];
  solvedPerDay: Map<string, number>;
}

const FALLBACK: PuzzleInfo = { kind: 'mistake', moves: 1 };

/** Everything the Progress page and the header show, in one pass over the attempts. */
export function progressOf(input: ProgressInput): Progress {
  const attempts = [...input.attempts].sort((a, b) => a.attemptedAt - b.attemptedAt);
  const tried = new Set<string>();
  const solvedPerDay = new Map<string, number>();
  const gamesTrained = new Set<string>();
  let xp = 0;
  let solved = 0;
  let run = 0;
  let bestRun = 0;
  let longestLine = 0;

  for (const a of attempts) {
    // The first-try bonus goes to the earliest attempt at a puzzle, whichever device made
    // it, so every device that has the same attempts computes the same XP.
    const known = attemptInfo(a, input.puzzleInfo(a.puzzleId));
    const info = { kind: known.kind, moves: attemptMoves(a, known) };
    xp += attemptXp(a.solved, info, !tried.has(a.puzzleId));
    tried.add(a.puzzleId);
    if (!a.solved) {
      run = 0;
      continue;
    }
    solved++;
    run++;
    bestRun = Math.max(bestRun, run);
    longestLine = Math.max(longestLine, info.moves);
    gamesTrained.add(a.puzzleId.slice(0, a.puzzleId.lastIndexOf(':')));
    const day = dayKey(a.attemptedAt, input.offsetMinutes);
    solvedPerDay.set(day, (solvedPerDay.get(day) ?? 0) + 1);
  }

  const today = dayKey(input.now, input.offsetMinutes);
  const streak = streakOf(solvedPerDay, input.goal, today);
  return {
    xp,
    level: levelOf(xp),
    today: { day: today, solved: solvedPerDay.get(today) ?? 0, goal: input.goal },
    streak,
    achievements: achievementsOf({
      solved,
      retired: input.retired,
      bestStreak: streak.best,
      bestRun,
      longestLine,
      gamesAnalyzed: input.gamesAnalyzed,
      gamesTrained: gamesTrained.size,
    }),
    solvedPerDay,
  };
}
