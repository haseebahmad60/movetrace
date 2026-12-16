import { toCentipawns, winPercent } from './eval';
import type { Color } from './eval';
import type { PositionAnalysis } from './mistakes';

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
function whiteWins(positions: PositionAnalysis[]): number[] {
  return positions.map((p, i) => {
    // Mate 0: the side to move is checkmated. White moves on even plies.
    if (p.eval.mate === 0) return i % 2 === 0 ? 0 : 100;
    return winPercent(toCentipawns(p.eval));
  });
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function standardDeviation(xs: number[]): number {
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length);
}

/**
 * Game accuracy for one color, or null if they made no moves.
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
export function gameAccuracy(positions: PositionAnalysis[], color: Color): number | null {
  const wins = whiteWins(positions);
  const n = wins.length;
  if (n < 2) return null;

  const size = clamp(Math.floor((n - 1) / 10), 2, 8);
  const windows: number[][] = [];
  for (let i = 0; i < Math.min(size, n) - 2; i++) windows.push(wins.slice(0, size));
  if (n <= size) windows.push(wins);
  else for (let i = 0; i + size <= n; i++) windows.push(wins.slice(i, i + size));
  const weights = windows.map((w) => clamp(standardDeviation(w), 0.5, 12));

  const accs: number[] = [];
  const ws: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const mover: Color = i % 2 === 0 ? 'white' : 'black';
    if (mover !== color) continue;
    const before = mover === 'white' ? wins[i]! : 100 - wins[i]!;
    const after = mover === 'white' ? wins[i + 1]! : 100 - wins[i + 1]!;
    accs.push(moveAccuracy(before, after));
    ws.push(weights[i] ?? weights[weights.length - 1]!);
  }
  if (!accs.length) return null;

  const weighted = accs.reduce((s, a, i) => s + a * ws[i]!, 0) / ws.reduce((s, w) => s + w, 0);
  // Lichess counts an accuracy below 1 as 1 here, so one 0 doesn't make the mean 0.
  const harmonic = accs.length / accs.reduce((s, a) => s + 1 / Math.max(1, a), 0);
  return Math.round(((weighted + harmonic) / 2) * 10) / 10;
}
