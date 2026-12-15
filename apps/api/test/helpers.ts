import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import type { Db } from '../src/db/client';
import * as schema from '../src/db/schema';

export const ORIGIN = 'http://localhost:5173';

/**
 * A fresh app with its own in-memory Postgres (PGlite), with all migrations applied.
 * Each test file gets a clean database, and no Postgres server is needed.
 */
export async function createTestApp() {
  const client = new PGlite();
  const pg = drizzle(client, { schema });
  await migrate(pg, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  const db = pg as unknown as Db;
  const config = loadConfig({ DATABASE_URL: 'pglite://memory', ALLOWED_ORIGINS: ORIGIN });
  const app = await buildApp({ db, config });
  return {
    app,
    db,
    close: async () => {
      await app.close();
      await client.close();
    },
  };
}

type App = Awaited<ReturnType<typeof createTestApp>>['app'];

/** Signs up a user and returns the session cookie to send with later requests. */
export async function signUp(app: App, email = 'player@example.com', password = 'correct horse 1') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/signup',
    headers: { origin: ORIGIN },
    payload: { email, password },
  });
  const cookie = res.cookies.find((c) => c.name === 'mt_session');
  if (!cookie) throw new Error(`signup failed: ${res.statusCode} ${res.body}`);
  return { cookie: `mt_session=${cookie.value}`, user: res.json().user as { id: string } };
}
