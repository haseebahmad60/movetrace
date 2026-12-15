import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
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

  const pool = new pg.Pool({ connectionString: databaseUrl, max: 5 });
  const db = drizzle(pool, { schema });
  return {
    db: db as unknown as Db,
    migrate: (dir) => migrate(db, { migrationsFolder: dir }),
    close: () => pool.end(),
  };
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
