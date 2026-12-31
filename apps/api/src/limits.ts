import { eq, sql } from 'drizzle-orm';
import type { Db } from './db/client';
import type { gameAnalyses, repeatedPositions } from './db/schema';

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
  /** The answers for repeated positions, packed: about 200,000 positions (D-631). */
  repeatBytes: 5 * 1024 * 1024,
  /** Accounts with a password, from everywhere together. Google accounts don't count. */
  signupsPerHour: 100,
  /** Neon's free plan has 500 MB. Above this, no new accounts with a password. */
  databaseBytes: 400 * 1024 * 1024,
};
export type Limits = typeof LIMITS;

/**
 * How many more bytes this user may store in a table of packed engine results. None when the
 * free database is nearly full: puzzles and progress need the room, and a device can work the
 * results out itself.
 */
export async function roomFor(
  tx: Pick<Db, 'select'>,
  table: typeof gameAnalyses | typeof repeatedPositions,
  userId: string,
  bytes: number,
  limits: Limits,
): Promise<number> {
  const [row] = await tx
    .select({
      used: sql<number>`coalesce(sum(octet_length(${table.data})), 0)::int`,
      full: sql<boolean>`pg_database_size(current_database()) > ${limits.databaseBytes}`,
    })
    .from(table)
    .where(eq(table.userId, userId));
  return row!.full ? 0 : bytes - row!.used;
}
