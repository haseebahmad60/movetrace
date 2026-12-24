import type { GameResult, TimeClass } from './game';

/*
 * "Are you improving?", answered from the rating (decision D-390).
 *
 * A rating goes up and down by luck too. So the change is put next to the swing that a player
 * of unchanged strength shows over as many games.
 *
 * Where that swing comes from: a win against an equal opponent gives half a step, a loss takes
 * it. That is a random walk. But the rating is also pulled back: above your real strength you
 * are expected to score more than you do, so you lose points on average. After some hundred
 * games both balance out, and the swing stops growing.
 */

/** One game with the player's rating after it, as Chess.com gives it. */
export interface RatedGame {
  id: string;
  /** Each account has its own rating, so a report is about one account. */
  account: string;
  playedAt: number;
  timeClass: TimeClass;
  result: GameResult;
  rating: number;
  opponent: string;
  opponentRating: number | null;
}

/** Fewer games than this say nothing about a rating. */
export const MIN_RATED_GAMES = 10;

/** How much the expected score changes per rating point, between equal players. */
const PULL = Math.LN10 / 1600;

/** The step of an active player on Chess.com: about 8 points for beating an equal opponent. */
const USUAL_STEP = 16;
/** A step can't be read from a game where the result was no surprise: points are rounded. */
const MIN_SURPRISE = 0.25;
const MIN_STEPS = 5;

const POINTS: Record<GameResult, number> = { win: 1, draw: 0.5, loss: 0 };

function median(xs: readonly number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * How much more (or less) the game brought than expected, from the rating before it. Null when
 * that is not known, or too little to be seen in a rating.
 */
function surpriseOf(g: RatedGame, before: number | undefined): number | null {
  if (before === undefined || g.opponentRating === null) return null;
  const expected = 1 / (1 + 10 ** ((g.opponentRating - before) / 400));
  const surprise = POINTS[g.result] - expected;
  return Math.abs(surprise) >= MIN_SURPRISE ? surprise : null;
}

/**
 * Chess.com's list has unrated games too. A stored game doesn't say so, but it shows: the
 * rating stays the same after a result that should have moved it.
 */
const isUnrated = (g: RatedGame, before: number | undefined) =>
  g.rating === before && surpriseOf(g, before) !== null;

/** The step of each game: its rating change divided by how surprising the result was. */
function stepsOf(games: readonly RatedGame[]): (number | null)[] {
  return games.map((g, i) => {
    const before = games[i - 1]?.rating;
    const surprise = surpriseOf(g, before);
    if (surprise === null) return null;
    const step = (g.rating - before!) / surprise;
    // A negative step means that games in between are missing here.
    return step > 0 ? step : null;
  });
}

const known = (steps: readonly (number | null)[]) => steps.filter((s) => s !== null);

/** A new account's rating jumps in big steps until it has found its level. */
const SETTLED_STEPS = 2.5;

/** How many of the first games to skip, because the rating was still finding its level. */
function settlingGames(steps: readonly (number | null)[]): number {
  const all = known(steps);
  if (all.length < MIN_STEPS * 2) return 0;
  const limit = SETTLED_STEPS * median(all);
  for (let i = 0; i < steps.length; i++) {
    const next = known(steps.slice(i)).slice(0, MIN_STEPS);
    if (next.length < MIN_STEPS || median(next) <= limit) return i;
  }
  return 0;
}

/**
 * The usual swing over `games` games: how far a rating moves with no change in strength. This
 * is one standard deviation. `draws` is the share of games drawn, which move a rating less.
 * On 143,000 stretches of 20 real games the swing was 0.99 times this (learn note 85).
 */
export function usualSwing(games: number, step = USUAL_STEP, draws = 0): number {
  const keep = 1 - PULL * step;
  const settled = (step ** 2 * (1 - draws)) / 4 / (1 - keep ** 2);
  return Math.sqrt(2 * settled * (1 - keep ** games));
}

/** The chance of a value more than `z` standard deviations above the average. */
export function chanceAbove(z: number): number {
  // Abramowitz and Stegun, formula 26.2.17. Exact to seven digits.
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail =
    (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) *
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? tail : 1 - tail;
}

export type RatingVerdict =
  'up' | 'probably up' | 'level' | 'probably down' | 'down' | 'too few games';

export interface RatingPoint {
  id: string;
  playedAt: number;
  rating: number;
  result: GameResult;
  opponent: string;
  /** How far from the start luck can bring the rating by now: two usual swings. */
  luck: number;
}

export interface RatingReport {
  account: string;
  timeClass: TimeClass;
  /** Games in the range, and in all. */
  games: number;
  total: number;
  /** The first games of the account that are left out of the comparison, see settlingGames. */
  settling: number;
  from: number;
  to: number;
  change: number;
  /** Up to this change can be luck: two usual swings. */
  luck: number;
  /** The chance of a change this big, in this direction, with no change in strength. */
  chance: number;
  verdict: RatingVerdict;
  record: Record<GameResult, number>;
  scorePct: number;
  opponents: number | null;
  /** The highest rating of all games, not only of the range. */
  peak: { rating: number; playedAt: number };
  /** The strongest opponent beaten in the range. */
  bestWin: { id: string; opponent: string; rating: number; playedAt: number } | null;
  /** The longest run of wins in the range. */
  streak: number;
  /** Oldest first. The first one is where the range starts from. */
  points: RatingPoint[];
  /** What the rating did over all games. Null when the range already has them all. */
  overall: Pick<RatingReport, 'games' | 'change' | 'verdict'> | null;
}

/** One usual swing is a hint, two are hardly luck any more. */
function verdictOf(z: number): RatingVerdict {
  if (z >= 2) return 'up';
  if (z >= 1) return 'probably up';
  if (z <= -2) return 'down';
  if (z <= -1) return 'probably down';
  return 'level';
}

/** One game can't move a settled rating by more than one step. More means missing games. */
const JUMP_STEPS = 2;

/**
 * The rating over the last `range` games (null: all) of one account in one time control.
 * Null when there is no rated game.
 */
export function ratingReport(
  list: readonly RatedGame[],
  range: number | null,
): RatingReport | null {
  if (!list.length) return null;
  const all = [...list]
    .sort((a, b) => a.playedAt - b.playedAt)
    .filter((g, i, sorted) => !isUnrated(g, sorted[i - 1]?.rating));
  const steps = stepsOf(all);
  const settling = settlingGames(steps);
  // A range starts at the rating before its first game, so at the game before it. When that
  // one is missing or not settled, it starts at the rating after its own first game.
  const before = range === null ? -1 : all.length - range - 1;
  const start = Math.max(before, settling);
  const shown = all.slice(start);
  const played = before >= settling ? shown.slice(1) : shown;

  const inRange = known(steps.slice(start + 1));
  const usable = inRange.length >= MIN_STEPS ? inRange : known(steps);
  const step = usable.length ? median(usable) : USUAL_STEP;

  const record = { win: 0, draw: 0, loss: 0 };
  let run = 0;
  let streak = 0;
  for (const g of played) {
    record[g.result]++;
    run = g.result === 'win' ? run + 1 : 0;
    streak = Math.max(streak, run);
  }

  const draws = record.draw / played.length;
  const jump = shown.findIndex(
    (g, i) => i > 0 && Math.abs(g.rating - shown[i - 1]!.rating) > JUMP_STEPS * step,
  );
  /** The swing at the i-th shown game. After a jump, any number of games may be missing. */
  const swingAt = (i: number) => usualSwing(jump > 0 && i >= jump ? Infinity : i, step, draws);

  const from = shown[0]!.rating;
  const to = shown.at(-1)!.rating;
  const swing = swingAt(shown.length - 1);
  const z = swing ? (to - from) / swing : 0;
  const faced = played.flatMap((g) => g.opponentRating ?? []);
  const won = played.filter((g) => g.result === 'win' && g.opponentRating !== null);
  const best = won.length
    ? won.reduce((a, b) => (b.opponentRating! > a.opponentRating! ? b : a))
    : null;
  const peak = all.slice(settling).reduce((a, b) => (b.rating > a.rating ? b : a));
  const whole = start > settling ? ratingReport(list, null) : null;
  return {
    account: all[0]!.account,
    timeClass: all[0]!.timeClass,
    games: played.length,
    total: all.length,
    settling,
    from,
    to,
    change: to - from,
    luck: Math.round(2 * swing),
    chance: chanceAbove(Math.abs(z)),
    verdict: played.length < MIN_RATED_GAMES ? 'too few games' : verdictOf(z),
    record,
    scorePct: Math.round(((record.win + record.draw / 2) / played.length) * 100),
    opponents: faced.length ? Math.round(faced.reduce((s, r) => s + r, 0) / faced.length) : null,
    peak: { rating: peak.rating, playedAt: peak.playedAt },
    bestWin: best && {
      id: best.id,
      opponent: best.opponent,
      rating: best.opponentRating!,
      playedAt: best.playedAt,
    },
    streak,
    points: shown.map((g, i) => ({
      id: g.id,
      playedAt: g.playedAt,
      rating: g.rating,
      result: g.result,
      opponent: g.opponent,
      luck: 2 * swingAt(i),
    })),
    overall: whole && { games: whole.games, change: whole.change, verdict: whole.verdict },
  };
}
