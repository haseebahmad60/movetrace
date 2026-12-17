/*
 * Glicko-2 puzzle rating (decision D-055), the system Lichess uses for puzzles.
 * Mark Glickman's paper "Example of the Glicko-2 system" describes each step; the names
 * below follow it. One puzzle is one rating period with one game.
 */

export interface Rating {
  rating: number;
  /** Rating deviation: how unsure the rating is. Starts high and shrinks with play. */
  rd: number;
  /** Volatility: how much the rating is expected to jump around. */
  vol: number;
  /** Puzzles rated so far. */
  games: number;
}

/** Lichess starts every player at 1500 and shows the rating as provisional at first. */
export const START_RATING: Rating = { rating: 1500, rd: 350, vol: 0.06, games: 0 };
/** Above this deviation the rating is shown as provisional ("?"). Lichess uses 110. */
export const PROVISIONAL_RD = 110;
/** Puzzle ratings are estimates with this much uncertainty. */
export const PUZZLE_RD = 80;
const TAU = 0.5;
const SCALE = 173.7178;

/**
 * The player's new rating after one puzzle. `score` is 1 for a clean solve, 0.5 for a
 * solve after a hint or a retry, 0 for a fail.
 */
export function rate(player: Rating, puzzleRating: number, score: number): Rating {
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.rd / SCALE;
  const muJ = (puzzleRating - 1500) / SCALE;
  const phiJ = PUZZLE_RD / SCALE;

  const g = 1 / Math.sqrt(1 + (3 * phiJ * phiJ) / (Math.PI * Math.PI));
  const e = 1 / (1 + Math.exp(-g * (mu - muJ)));
  const v = 1 / (g * g * e * (1 - e));
  const delta = v * g * (score - e);

  // New volatility, by the Illinois algorithm (step 5 of the paper).
  const a = Math.log(player.vol * player.vol);
  const f = (x: number) =>
    (Math.exp(x) * (delta * delta - phi * phi - v - Math.exp(x))) /
      (2 * (phi * phi + v + Math.exp(x)) ** 2) -
    (x - a) / (TAU * TAU);
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else {
    let k = 1;
    while (f(a - k * TAU) < 0) k++;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else fA = fA / 2;
    B = C;
    fB = fC;
  }
  const vol = Math.exp(A / 2);

  const phiStar = Math.sqrt(phi * phi + vol * vol);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * g * (score - e);
  return {
    rating: Math.round((newMu * SCALE + 1500) * 10) / 10,
    rd: Math.max(45, Math.round(newPhi * SCALE * 10) / 10),
    vol,
    games: player.games + 1,
  };
}

/** The chance (0 to 1) that a player of `rating` solves a puzzle of `puzzleRating`. */
export function expectedScore(rating: number, puzzleRating: number): number {
  return 1 / (1 + 10 ** ((puzzleRating - rating) / 400));
}

/**
 * How one puzzle counts for the rating (D-055): 1 for solving it with no help, 0.5 when
 * a hint or the second try was needed, 0 for a fail. Lichess counts any help as a loss;
 * Movetrace is gentler because every puzzle is the player's own mistake.
 */
export function puzzleScore(solved: boolean, usedHelp: boolean): number {
  if (!solved) return 0;
  return usedHelp ? 0.5 : 1;
}
