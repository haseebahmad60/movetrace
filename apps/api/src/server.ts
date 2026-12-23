import { fileURLToPath } from 'node:url';
import { buildApp } from './app';
import { loadConfig } from './config';
import { createDb } from './db/client';

const config = loadConfig();
const database = await createDb(config.DATABASE_URL);

// Both src/server.ts and the built dist/server.js sit one folder below apps/api,
// so ../drizzle finds the migrations in both cases.
await database.migrate(fileURLToPath(new URL('../drizzle', import.meta.url)));

const app = await buildApp({ db: database.db, config, logger: true });

app.listen({ port: config.PORT, host: config.HOST }).catch((err: unknown) => {
  app.log.error(err);
  process.exit(1);
});
