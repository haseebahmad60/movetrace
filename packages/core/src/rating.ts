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
  /**
   * The game rating the puzzle rating started from (D-058), or null when there were no
   * rated games. Missing on ratings saved before D-058, which started at 1500.
   */
  seededFrom?: number | null;
  /**
   * Set once when a rating from before D-058 was moved to the current scale (D-075). Its
   * presence, like seededFrom's, marks a rating on the current scale.
   */
  migration?: RatingMigration;
}

/** How an old rating was moved to the current scale, and what it was before (D-075). */
export interface RatingMigration {
  /**
   * "replayed": rebuilt from the player's first attempts with today's difficulty model.
   * "widened": too little history to replay; the old value kept, its deviation widened so
   * the next puzzles correct it quickly.
   */
  method: 'replayed' | 'widened';
  /** The old rating as it was saved, kept so no history is lost. */
  from: { rating: number; rd: number; vol: number; games: number };
  /** First attempts replayed, and first attempts whose puzzle difficulty is unknown. */
  replayed: number;
  unknown: number;
  at: number;
}

/** With no games to go on, start in the middle with a wide deviation, like Lichess. */
export const START_RATING: Rating = {
  rating: 1500,
  rd: 350,
  vol: 0.06,
  games: 0,
  seededFrom: null,
};

/**
 * Deviation for a rating seeded from the player's games. Narrower than 350 because the
 * game rating is real evidence, still wide enough to move quickly in the first puzzles.
 */
export const SEEDED_RD = 250;

/**
 * Where the puzzle rating starts (D-058). Puzzles are rated on the scale of the player's
 * game rating (estimatePuzzleRating), so the player starts there too: the median of
 * their recent game ratings. The median ignores a few odd games (a new account, a
 * different time control). With no rated games, START_RATING.
 */
export function startRating(gameRatings: readonly (number | null)[]): Rating {
  const known = gameRatings.filter((r): r is number => typeof r === 'number' && r > 0);
  if (!known.length) return START_RATING;
  const sorted = [...known].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  const rating = Math.round(Math.min(3000, Math.max(400, median)));
  return { rating, rd: SEEDED_RD, vol: 0.06, games: 0, seededFrom: rating };
}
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
    // seededFrom and migration go along: they say which scale the rating is on.
    ...player,
    rating: Math.round((newMu * SCALE + 1500) * 10) / 10,
    rd: Math.max(45, Math.round(newPhi * SCALE * 10) / 10),
    vol,
    games: player.games + 1,
  };
}

/** True for a rating on the current scale (D-058): seeded from games, or migrated. */
export function onCurrentScale(r: Rating): boolean {
  return r.seededFrom !== undefined || r.migration !== undefined;
}

/** Below this share of first attempts with a known difficulty, an old rating isn't replayed. */
export const REPLAY_MIN_COVERAGE = 0.8;

/** One first attempt at a puzzle, for the migration. */
export interface FirstAttempt {
  solved: boolean;
  /** Missing on attempts saved before D-074: counted as no help. */
  usedHelp?: boolean;
  /** The puzzle's difficulty on today's scale, or null when it can't be known any more. */
  puzzleRating: number | null;
}

/**
 * Moves a rating saved before D-058 (it started at 1500 whatever the player's level) to
 * the current scale, once (D-075).
 *
 * - When at least REPLAY_MIN_COVERAGE of the player's first attempts (in time order)
 *   still have a known difficulty, the rating is rebuilt: from `start` (the player's
 *   game-rating start, startRating), each first attempt is rated again with today's
 *   difficulty. Attempts whose difficulty is unknown are left out and counted.
 * - Otherwise there is too little to replay. The old value is kept, but its deviation is
 *   widened to at least SEEDED_RD, so the next puzzles, rated on the new scale, move it
 *   quickly to where it belongs. Nothing is invented for the missing puzzles.
 *
 * The old rating is kept inside `migration.from` either way.
 */
export function migrateOldRating(
  old: Rating,
  start: Rating,
  firsts: readonly FirstAttempt[],
  now: number,
): Rating {
  const from = { rating: old.rating, rd: old.rd, vol: old.vol, games: old.games };
  const known = firsts.filter((f) => f.puzzleRating !== null);
  const unknown = firsts.length - known.length;
  if (firsts.length > 0 && known.length / firsts.length >= REPLAY_MIN_COVERAGE) {
    let r: Rating = { ...start };
    for (const f of known) r = rate(r, f.puzzleRating!, puzzleScore(f.solved, f.usedHelp ?? false));
    return {
      ...r,
      migration: { method: 'replayed', from, replayed: known.length, unknown, at: now },
    };
  }
  return {
    rating: old.rating,
    rd: Math.max(old.rd, SEEDED_RD),
    vol: old.vol,
    games: old.games,
    migration: { method: 'widened', from, replayed: 0, unknown, at: now },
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
