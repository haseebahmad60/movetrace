import { moverOf, type MistakeKind } from './classify';
import type { Color } from './eval';
import type { ClockProblem, TimeClass } from './game';
import type { Mistake } from './mistakes';
import { PHASES, type Phase } from './phase';

/*
 * The clock report (decision D-066): how often the player goes wrong with how much time
 * left on their clock.
 *
 * Honesty rules:
 * - The time is what the player had when their turn began, not what was left afterwards
 *   (D-271): a move that took 40 of 45 seconds was not played with 5 on the clock.
 * - A rate needs a denominator. "Moves" are the player's own moves that began with a clock
 *   in the range, read from the PGN's [%clk] comments of analyzed games. The rate is
 *   errors per 100 such moves.
 * - The phase split has no per-move denominator (a move's phase needs the position, which
 *   would mean replaying every game), so it shows counts and shares only, and says so.
 * - Every number comes with its sample size, and small samples are marked.
 * - The report shows what happens together. It never says time pressure *causes*
 *   mistakes: positions in time trouble are often harder too, and bullet games, which
 *   spend more time under 10 seconds, are a different game.
 */

export type ClockBucket = 'lt10' | '10to30' | '30to60' | 'gt60';

export const CLOCK_BUCKETS: readonly {
  id: ClockBucket;
  label: string;
  min: number;
  max: number;
}[] = [
  { id: 'lt10', label: 'Under 10 seconds', min: 0, max: 10 },
  { id: '10to30', label: '10 to 30 seconds', min: 10, max: 30 },
  { id: '30to60', label: '30 to 60 seconds', min: 30, max: 60 },
  { id: 'gt60', label: 'Over 60 seconds', min: 60, max: Infinity },
];

export function clockBucket(seconds: number): ClockBucket {
  return CLOCK_BUCKETS.find((b) => seconds >= b.min && seconds < b.max)?.id ?? 'gt60';
}

export function isClockBucket(x: string): x is ClockBucket {
  return CLOCK_BUCKETS.some((b) => b.id === x);
}

/** Below these, a rate is shown but marked as too small to lean on. */
export const MIN_CLOCK_MOVES = 100;
export const MIN_CLOCK_ERRORS = 5;

export type SampleSize = 'none' | 'small' | 'enough';

export interface ClockCell {
  /** The player's moves begun with this much time (the denominator). */
  moves: number;
  /** All errors: blunders, mistakes and missed wins. */
  errors: number;
  blunders: number;
  /** Ordinary mistakes (not blunders, not missed wins). */
  mistakes: number;
  missedWins: number;
  /** Errors per 100 moves, null without moves. */
  rate: number | null;
  /** Blunders as a share (0-100) of the errors, null without errors. */
  blunderShare: number | null;
  sample: SampleSize;
}

/** One analyzed game, reduced to what the clock report needs. */
export interface ClockGame {
  id: string;
  timeClass: TimeClass;
  color: Color;
  /**
   * The clock when each ply began, both players, from clocksBefore: null when it can't be
   * known. Empty when the PGN has none.
   */
  clocks: (number | null)[];
  /** Who made ply 0. White unless the game was set up with Black to move. */
  firstMover?: Color;
  /** Set when the readings can't be matched to their moves: the game is left out. */
  clockProblem?: ClockProblem | null;
}

export interface ClockReport {
  all: Record<ClockBucket, ClockCell>;
  byTimeClass: Record<TimeClass, Record<ClockBucket, ClockCell>>;
  /** Counts only: phase has no per-move denominator (see above). */
  byPhase: Record<Phase, Record<ClockBucket, { errors: number; blunders: number }>>;
  gamesWithClocks: number;
  gamesWithoutClocks: number;
  /**
   * Games with clock comments that could not be matched to their moves (D-072): left out
   * of every rate, moves and errors alike. Counted in gamesWithoutClocks too.
   */
  gamesUnaligned: number;
  /** The player's moves, in games with clocks, whose time can't be known. Not counted. */
  movesWithoutClock: number;
  /** Errors in analyzed games whose move had no clock reading. Left out of every table. */
  errorsWithoutClock: number;
}

const TIME_CLASSES: readonly TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily'];

function emptyCell(): ClockCell {
  return {
    moves: 0,
    errors: 0,
    blunders: 0,
    mistakes: 0,
    missedWins: 0,
    rate: null,
    blunderShare: null,
    sample: 'none',
  };
}
const row = <T>(make: () => T) =>
  Object.fromEntries(CLOCK_BUCKETS.map((b) => [b.id, make()])) as Record<ClockBucket, T>;

function add(cell: ClockCell, kind: MistakeKind) {
  cell.errors++;
  if (kind === 'blunder') cell.blunders++;
  else if (kind === 'missed_win') cell.missedWins++;
  else cell.mistakes++;
}

function finish(cell: ClockCell) {
  cell.rate = cell.moves ? Math.round((cell.errors / cell.moves) * 1000) / 10 : null;
  cell.blunderShare = cell.errors ? Math.round((cell.blunders / cell.errors) * 100) : null;
  cell.sample =
    cell.moves === 0
      ? 'none'
      : cell.moves < MIN_CLOCK_MOVES || cell.errors < MIN_CLOCK_ERRORS
        ? 'small'
        : 'enough';
}

/**
 * Builds the report from analyzed games (with their clocks) and their mistakes.
 * Mistakes of games not in `games` are ignored, so the moves and the errors always come
 * from the same games. An error's clock is read from the same per-ply readings as the
 * moves (D-072), at the error's ply, so the numerator and the denominator use the same
 * data: a move without a reading is in neither.
 */
export function clockReport(
  games: readonly ClockGame[],
  mistakes: readonly Pick<Mistake, 'gameId' | 'ply' | 'kind' | 'phase'>[],
): ClockReport {
  const all = row(emptyCell);
  const byTimeClass = Object.fromEntries(TIME_CLASSES.map((t) => [t, row(emptyCell)])) as Record<
    TimeClass,
    Record<ClockBucket, ClockCell>
  >;
  const byPhase = Object.fromEntries(
    PHASES.map((p) => [p, row(() => ({ errors: 0, blunders: 0 }))]),
  ) as ClockReport['byPhase'];
  const gameOf = new Map(games.map((g) => [g.id, g]));
  const usable = (g: ClockGame) => !g.clockProblem && g.clocks.some((c) => c !== null);
  const mover = (g: ClockGame, ply: number) => moverOf(ply, g.firstMover);
  let gamesWithClocks = 0;
  let gamesUnaligned = 0;
  let movesWithoutClock = 0;

  for (const g of games) {
    if (g.clockProblem && g.clocks.length) gamesUnaligned++;
    if (!usable(g)) continue;
    gamesWithClocks++;
    g.clocks.forEach((seconds, ply) => {
      if (mover(g, ply) !== g.color) return;
      if (seconds === null) {
        movesWithoutClock++;
        return;
      }
      const b = clockBucket(seconds);
      all[b].moves++;
      byTimeClass[g.timeClass][b].moves++;
    });
  }

  let errorsWithoutClock = 0;
  for (const m of mistakes) {
    const g = gameOf.get(m.gameId);
    if (!g) continue;
    const seconds = usable(g) && mover(g, m.ply) === g.color ? (g.clocks[m.ply] ?? null) : null;
    if (seconds === null) {
      errorsWithoutClock++;
      continue;
    }
    const b = clockBucket(seconds);
    add(all[b], m.kind);
    add(byTimeClass[g.timeClass][b], m.kind);
    byPhase[m.phase][b].errors++;
    if (m.kind === 'blunder') byPhase[m.phase][b].blunders++;
  }

  for (const b of CLOCK_BUCKETS) {
    finish(all[b.id]);
    for (const t of TIME_CLASSES) finish(byTimeClass[t][b.id]);
  }
  return {
    all,
    byTimeClass,
    byPhase,
    gamesWithClocks,
    gamesWithoutClocks: games.length - gamesWithClocks,
    gamesUnaligned,
    movesWithoutClock,
    errorsWithoutClock,
  };
}
