import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import * as schema from './schema';

/**
 * The database type the rest of the API uses. Both the real Postgres driver
 * (node-postgres) and PGlite in tests produce this type, so routes work with either.
 */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export function createDb(databaseUrl: string) {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 5 });
  const db = drizzle(pool, { schema });
  return {
    db: db as unknown as Db,
    /** Applies any migration files in `dir` that haven't run yet. */
    migrate: (dir: string) => migrate(db, { migrationsFolder: dir }),
    close: () => pool.end(),
  };
}
