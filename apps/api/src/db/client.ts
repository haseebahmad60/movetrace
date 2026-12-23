import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { reportError } from '../errors';
import * as schema from './schema';

/**
 * The database type the rest of the API uses. Both the real Postgres driver
 * (node-postgres) and PGlite produce this type, so routes work with either.
 */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Database {
  db: Db;
  /** Applies any migration files in `dir` that haven't run yet. */
  migrate: (dir: string) => Promise<void>;
  close: () => Promise<void>;
}

/**
 * Connects to Postgres. A URL starting with "pglite://" uses PGlite instead: Postgres
 * compiled to WASM, running inside this process. "pglite://.pglite" keeps the data in
 * apps/api/.pglite, so you can run the API locally with nothing installed (decision D-020).
 */
export async function createDb(databaseUrl: string): Promise<Database> {
  if (databaseUrl.startsWith('pglite://'))
    return createPglite(databaseUrl.slice('pglite://'.length));

  const pool = new pg.Pool({
    connectionString: strictSsl(databaseUrl),
    max: 5,
    // Fail with a clear error instead of waiting forever when the database is unreachable.
    connectionTimeoutMillis: 15_000,
  });
  // Neon closes connections nobody uses. The pool replaces them by itself, but without a
  // listener Node treats this event as a crash and stops the whole process (D-201).
  pool.on('error', (err) => void reportError(err, 'Idle database connection'));
  const db = drizzle(pool, { schema });
  return {
    db: db as unknown as Db,
    migrate: (dir) => migrateAlone(pool, () => migrate(db, { migrationsFolder: dir })),
    close: () => pool.end(),
  };
}

/** Any number works, as long as every copy of the API uses the same one. */
const MIGRATION_LOCK = 20_261_223;

/**
 * Runs the migrations while holding a lock in the database, so two fresh copies of the API
 * take turns. Without it both ran the same migration after a deploy, and the second one
 * failed with "column already exists" (D-201).
 *
 * The lock belongs to a transaction, not to the connection: Neon's pooler may hand the
 * connection to someone else between two transactions. It ends by itself if we crash.
 */
async function migrateAlone(pool: pg.Pool, run: () => Promise<void>): Promise<void> {
  const holder = await pool.connect();
  let failed: unknown;
  try {
    await holder.query('BEGIN');
    await holder.query("SET LOCAL lock_timeout = '20s'");
    await holder.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
    await run();
    await holder.query('COMMIT');
  } catch (err) {
    failed = err;
    throw err;
  } finally {
    // After an error the connection may be half-way through: destroy it, don't reuse it.
    holder.release(failed !== undefined);
  }
}

/**
 * "sslmode=require" already means "verify-full" in our Postgres driver, but it warns about
 * that at every start. Vercel counts each warning as an error, which hides the real ones.
 */
export function strictSsl(databaseUrl: string): string {
  return databaseUrl.replace(/([?&]sslmode=)(?:prefer|require|verify-ca)(?=&|$)/, '$1verify-full');
}

async function createPglite(dataDir: string): Promise<Database> {
  // Loaded only when asked for, so production never touches PGlite.
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle: drizzlePglite } = await import('drizzle-orm/pglite');
  const { migrate: migratePglite } = await import('drizzle-orm/pglite/migrator');
  const client = new PGlite(dataDir === 'memory' || dataDir === '' ? undefined : dataDir);
  const db = drizzlePglite(client, { schema });
  return {
    db: db as unknown as Db,
    migrate: (dir) => migratePglite(db, { migrationsFolder: dir }),
    close: () => client.close(),
  };
}
