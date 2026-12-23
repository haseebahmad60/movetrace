import { toCentipawns, winPercent } from './eval';
import type { Color } from './eval';
import { moverOf } from './classify';
import type { PositionAnalysis } from './mistakes';
import { PHASES, type Phase } from './phase';

/**
 * Accuracy: how close a player's moves were to the engine's, as one number from 0 to 100.
 * This follows Lichess's published method (lila, AccuracyPercent.scala), so the numbers
 * are comparable to what players see there. Decision D-032.
 */

/**
 * Accuracy of one move from the mover's win chance before and after it.
 * No loss gives 100. Bigger losses fall off along a curve Lichess fitted to sample points;
 * the +1 is their "uncertainty bonus" for imperfect analysis.
 */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100;
  const raw =
    103.1668100711649 * Math.exp(-0.04354415386753951 * (winBefore - winAfter)) - 3.166924740191411;
  return Math.min(100, Math.max(0, raw + 1));
}

/** White's win chance in each analyzed position. positions[i] is before ply i. */
function whiteWins(positions: PositionAnalysis[], first: Color): number[] {
  return positions.map((p, i) => {
    // Mate 0: the side to move is checkmated.
    if (p.eval.mate === 0) return moverOf(i, first) === 'white' ? 0 : 100;
    return winPercent(toCentipawns(p.eval));
  });
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function standardDeviation(xs: number[]): number {
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length);
}

/**
 * Game accuracy for one color, or null if they made no moves. `first` made the first move.
 *
 * Step by step:
 * 1. Turn every eval into White's win chance.
 * 2. Score each move with moveAccuracy, from the mover's side.
 * 3. Weight each move by how "volatile" the game was around it: the standard deviation of
 *    the win chances in a window of a few moves (about one tenth of the game, 2 to 8),
 *    clamped to 0.5..12. A slip in a calm position costs less than one in a sharp fight.
 * 4. Take the weighted mean and the harmonic mean of the player's move accuracies, and
 *    average the two. The harmonic mean drags the score down hard for a single blunder,
 *    which matches how a blunder feels.
 */
export function gameAccuracy(
  positions: PositionAnalysis[],
  color: Color,
  first: Color = 'white',
): number | null {
  return average(weightedMoves(positions, color, first));
}

interface WeightedMove {
  ply: number;
  accuracy: number;
  weight: number;
}

/** Steps 1 to 3: each move of one color with its accuracy and its weight. */
function weightedMoves(positions: PositionAnalysis[], color: Color, first: Color): WeightedMove[] {
  const wins = whiteWins(positions, first);
  const n = wins.length;
  if (n < 2) return [];

  const size = clamp(Math.floor((n - 1) / 10), 2, 8);
  const windows: number[][] = [];
  for (let i = 0; i < Math.min(size, n) - 2; i++) windows.push(wins.slice(0, size));
  if (n <= size) windows.push(wins);
  else for (let i = 0; i + size <= n; i++) windows.push(wins.slice(i, i + size));
  const weights = windows.map((w) => clamp(standardDeviation(w), 0.5, 12));

  const out: WeightedMove[] = [];
  for (let i = 0; i < n - 1; i++) {
    const mover = moverOf(i, first);
    if (mover !== color) continue;
    const before = mover === 'white' ? wins[i]! : 100 - wins[i]!;
    const after = mover === 'white' ? wins[i + 1]! : 100 - wins[i + 1]!;
    out.push({
      ply: i,
      accuracy: moveAccuracy(before, after),
      weight: weights[i] ?? weights[weights.length - 1]!,
    });
  }
  return out;
}

/** Step 4: the average of the weighted mean and the harmonic mean. Null without moves. */
function average(moves: WeightedMove[]): number | null {
  if (!moves.length) return null;
  const weighted =
    moves.reduce((s, m) => s + m.accuracy * m.weight, 0) / moves.reduce((s, m) => s + m.weight, 0);
  // Lichess counts an accuracy below 1 as 1 here, so one 0 doesn't make the mean 0.
  const harmonic = moves.length / moves.reduce((s, m) => s + 1 / Math.max(1, m.accuracy), 0);
  return Math.round(((weighted + harmonic) / 2) * 10) / 10;
}

/** Fewer moves than this in a phase say too little to give a number. */
export const MIN_ACCURACY_MOVES = 3;

/**
 * The same accuracy for each phase of one game (D-092), from the player's moves in that
 * phase. Null when they made fewer than MIN_ACCURACY_MOVES there.
 */
export function phaseAccuracy(
  positions: PositionAnalysis[],
  color: Color,
  phaseOf: (ply: number) => Phase,
  first: Color = 'white',
): Record<Phase, number | null> {
  const moves = weightedMoves(positions, color, first);
  return Object.fromEntries(
    PHASES.map((p) => {
      const mine = moves.filter((m) => phaseOf(m.ply) === p);
      return [p, mine.length < MIN_ACCURACY_MOVES ? null : average(mine)];
    }),
  ) as Record<Phase, number | null>;
}
