import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import vercel from '../vercel.json';
import { createDb } from '../src/db/client';

const apiDir = fileURLToPath(new URL('..', import.meta.url));

/** Runs the script the way the build on Vercel does, in a process of its own. */
function runMigrate(env: Record<string, string>): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ['--import', 'tsx', 'src/db/migrate.ts'],
      { cwd: apiDir, env: { PATH: process.env.PATH, ...env } },
      (err, stdout, stderr) =>
        resolve({ code: err ? Number(err.code) || 1 : 0, output: stdout + stderr }),
    );
  });
}

describe('the migration step of the build (D-590)', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'movetrace-migrate-'));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('comes after the build, so a build that fails changes nothing in the database', () => {
    expect(vercel.buildCommand).toBe('pnpm build && pnpm db:migrate');
  });

  it('skips a preview, which has no database', async () => {
    const res = await runMigrate({ VERCEL_ENV: 'preview' });
    expect(res).toEqual({ code: 0, output: 'Migrations skipped: this is a preview build\n' });
  });

  it('skips a preview that does have a database', async () => {
    const DATABASE_URL = `pglite://${join(dir, 'preview')}`;
    const res = await runMigrate({ VERCEL_ENV: 'preview', DATABASE_URL });
    expect(res.output).toContain('skipped');
  });

  it('applies the migrations in production, and a second run finds nothing to do', async () => {
    const DATABASE_URL = `pglite://${join(dir, 'production')}`;
    const env = { VERCEL_ENV: 'production', DATABASE_URL };
    expect(await runMigrate(env)).toEqual({ code: 0, output: 'Migrations applied\n' });
    expect((await runMigrate(env)).code).toBe(0);

    const database = await createDb(DATABASE_URL);
    const res = await database.db.execute(sql`SELECT count(*)::int AS n FROM users`);
    expect((res as unknown as { rows: { n: number }[] }).rows).toEqual([{ n: 0 }]);
    await database.close();
  });

  it('fails the build when production has no database address', async () => {
    const res = await runMigrate({ VERCEL_ENV: 'production' });
    expect(res.code).not.toBe(0);
    expect(res.output).toContain('DATABASE_URL');
  });

  it("fails the build when the database can't be reached", async () => {
    const DATABASE_URL = 'postgres://nobody:nothing@127.0.0.1:1/none';
    const res = await runMigrate({ VERCEL_ENV: 'production', DATABASE_URL });
    expect(res.code).not.toBe(0);
  });
});
