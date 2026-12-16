import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app';
import { loadConfig } from './config';
import { createDb } from './db/client';

/**
 * Entry point for Vercel (decision D-031). Vercel runs the API as a function, not a
 * long-running server, so there is no app.listen() here. The first request on a fresh
 * instance builds the app and runs the migrations; later requests reuse it.
 */
async function start() {
  const config = loadConfig();
  const database = await createDb(config.DATABASE_URL);
  try {
    // dist/vercel.js sits one folder below apps/api, like dist/server.js.
    await database.migrate(fileURLToPath(new URL('../drizzle', import.meta.url)));
    const app = await buildApp({ db: database.db, config, logger: true });
    await app.ready();
    return app;
  } catch (err) {
    await database.close();
    throw err;
  }
}

let starting: ReturnType<typeof start> | undefined;

/**
 * Starting can fail for reasons that pass: Neon's database is still waking up, or two
 * fresh instances run the migrations at the same moment. So a failed start is forgotten,
 * and the next request tries again, instead of the instance staying broken.
 */
function getApp() {
  starting ??= start().catch((err: unknown) => {
    starting = undefined;
    throw err;
  });
  return starting;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  let app;
  try {
    app = await getApp();
  } catch (err) {
    console.error('API failed to start', err);
    res.writeHead(503, { 'content-type': 'application/json', 'retry-after': '2' });
    res.end(JSON.stringify({ error: 'The server is starting. Please try again.' }));
    return;
  }
  // Hand the raw Node request to Fastify, exactly as its own HTTP server would.
  app.server.emit('request', req, res);
}
