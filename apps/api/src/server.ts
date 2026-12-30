import { fileURLToPath } from 'node:url';
import { buildApp } from './app';
import { loadConfig } from './config';
import { createDb } from './db/client';
import { safeError } from './errors';
import { pushFrom } from './push';
import { sendReminders } from './reminders';

const config = loadConfig();
const database = await createDb(config.DATABASE_URL);

// Both src/server.ts and the built dist/server.js sit one folder below apps/api,
// so ../drizzle finds the migrations in both cases.
await database.migrate(fileURLToPath(new URL('../drizzle', import.meta.url)));

const app = await buildApp({ db: database.db, config, logger: true });

// On Vercel a schedule does this (src/remind.ts).
const push = pushFrom(config.ALLOWED_ORIGINS[0]!, config.PROXY_SECRET);
setInterval(() => {
  sendReminders(database.db, push).catch((err: unknown) => app.log.error(safeError(err)));
}, 60 * 60_000);

app.listen({ port: config.PORT, host: config.HOST }).catch((err: unknown) => {
  app.log.error(err);
  process.exit(1);
});
