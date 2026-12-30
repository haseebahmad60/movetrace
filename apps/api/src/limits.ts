/**
 * How much is allowed. For one user (D-453): far more than a lifetime of chess, and here so one
 * account can't fill the free database for everyone. And for the whole site (D-541): a bot
 * with a thousand addresses gets around every limit per address.
 */
export const LIMITS = {
  accounts: 50,
  games: 50_000,
  mistakes: 100_000,
  attempts: 200_000,
  /** Engine results, packed. About 1.2 KB a game, so 25,000 analyzed games (D-612). */
  analysisBytes: 30 * 1024 * 1024,
  /** Accounts with a password, from everywhere together. Google accounts don't count. */
  signupsPerHour: 100,
  /** Neon's free plan has 500 MB. Above this, no new accounts with a password. */
  databaseBytes: 400 * 1024 * 1024,
};
export type Limits = typeof LIMITS;
