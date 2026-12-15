// Runs pending migrations against DATABASE_URL: pnpm --filter @movetrace/api db:migrate
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config';
import { createDb } from './client';

const config = loadConfig();
const { migrate, close } = await createDb(config.DATABASE_URL);
await migrate(fileURLToPath(new URL('../../drizzle', import.meta.url)));
await close();
console.log('Migrations applied');
