import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app';
import { loadConfig } from './config';
import { createDb } from './db/client';

/**
 * Entry point for Vercel (decision D-031). Vercel runs the API as a function, not a
 * long-running server, so there is no app.listen() here. The first request on a fresh
 * instance builds the app and runs the migrations once; later requests reuse it.
 */
const ready = (async () => {
  const config = loadConfig();
  const database = await createDb(config.DATABASE_URL);
  // dist/vercel.js sits one folder below apps/api, like dist/server.js.
  await database.migrate(fileURLToPath(new URL('../drizzle', import.meta.url)));
  const app = await buildApp({ db: database.db, config, logger: true });
  await app.ready();
  return app;
})();

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await ready;
  // Hand the raw Node request to Fastify, exactly as its own HTTP server would.
  app.server.emit('request', req, res);
}
