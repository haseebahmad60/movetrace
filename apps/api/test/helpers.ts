import { fileURLToPath } from 'node:url';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/client';
import type { Limits } from '../src/limits';

export const ORIGIN = 'http://localhost:5173';

/**
 * A fresh app with its own in-memory Postgres (PGlite), with all migrations applied.
 * Each test file gets a clean database, and no Postgres server is needed.
 */
export async function createTestApp(env: Record<string, string> = {}, limits?: Limits) {
  const config = loadConfig({
    DATABASE_URL: 'pglite://memory',
    ALLOWED_ORIGINS: ORIGIN,
    CHECK_LEAKED_PASSWORDS: 'false',
    ...env,
  });
  const database = await createDb(config.DATABASE_URL);
  await database.migrate(fileURLToPath(new URL('../drizzle', import.meta.url)));
  const app = await buildApp({ db: database.db, config, ...(limits && { limits }) });
  return {
    app,
    db: database.db,
    close: async () => {
      await app.close();
      await database.close();
    },
  };
}

type App = Awaited<ReturnType<typeof createTestApp>>['app'];

/** Signs up a user and returns the session cookie to send with later requests. */
export async function signUp(
  app: App,
  email = 'player@example.com',
  password = 'correct horse 1',
  headers: Record<string, string> = { origin: ORIGIN },
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/signup',
    headers,
    payload: { email, password },
  });
  const cookie = res.cookies.find((c) => c.name === 'mt_session');
  if (!cookie) throw new Error(`signup failed: ${res.statusCode} ${res.body}`);
  return { cookie: `mt_session=${cookie.value}`, user: res.json().user as { id: string } };
}
