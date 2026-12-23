import type { TimeClass } from './game';

/*
 * About which Lichess rating goes with a Chess.com rating (decision D-141).
 *
 * The two sites count from different starting points, so 1200 on one is not 1200 on the
 * other. The pairs below are averages over people who play on both sites, published at
 * https://chessiro.com/chess-rating-converter (read in December 2026). Single players
 * differ from them, often by 70 points and sometimes by much more, so the result only
 * picks a starting level. The page says it is approximate and lets the player change it.
 */
const PAIRS: Partial<Record<TimeClass, readonly (readonly [chesscom: number, lichess: number])[]>> =
  {
    bullet: [
      [550, 1060],
      [840, 1305],
      [1100, 1515],
      [1385, 1735],
      [1690, 1970],
      [2110, 2300],
      [2530, 2635],
    ],
    blitz: [
      [500, 1090],
      [900, 1360],
      [1200, 1555],
      [1500, 1755],
      [1800, 1950],
      [2200, 2210],
      [2600, 2475],
    ],
    rapid: [
      [815, 1290],
      [1170, 1555],
      [1500, 1795],
      [1800, 2015],
      [2110, 2260],
      [2430, 2615],
    ],
  };

/** Straight lines between the published pairs, and along the last one beyond them. */
export function approximateLichessRating(chesscom: number, timeClass: TimeClass): number | null {
  const pairs = PAIRS[timeClass];
  if (!pairs) return null;
  const next = pairs.findIndex(([x]) => x > chesscom);
  const i = next === -1 ? pairs.length - 1 : Math.max(1, next);
  const [x0, y0] = pairs[i - 1]!;
  const [x1, y1] = pairs[i]!;
  return Math.round(y0 + ((chesscom - x0) / (x1 - x0)) * (y1 - y0));
}
