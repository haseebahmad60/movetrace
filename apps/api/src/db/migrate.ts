// Runs pending migrations against DATABASE_URL: pnpm --filter @movetrace/api db:migrate
// It is also the last step of the build on Vercel (vercel.json, D-590). If it fails, the build
// fails, and the version that is live stays live.
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config';
import { createDb } from './client';

const vercelEnv = process.env.VERCEL_ENV;
if (vercelEnv && vercelEnv !== 'production') {
  // The migrations of a pull request are not approved yet. A preview has no DATABASE_URL either.
  console.log(`Migrations skipped: this is a ${vercelEnv} build`);
} else {
  const config = loadConfig();
  const database = await createDb(config.DATABASE_URL);
  try {
    await database.migrate(fileURLToPath(new URL('../../drizzle', import.meta.url)));
    console.log('Migrations applied');
  } finally {
    await database.close();
  }
}
