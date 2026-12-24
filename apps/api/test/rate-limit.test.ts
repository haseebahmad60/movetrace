import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { rateLimits } from '../src/db/schema';
import { countHit } from '../src/rate-limit';
import { createTestApp, ORIGIN } from './helpers';

/** Limits shared by every copy of the API (D-263). */
describe('shared rate limits', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let second: Awaited<ReturnType<typeof buildApp>>;
  beforeAll(async () => {
    t = await createTestApp();
    // Another copy of the API on the same database, as on Vercel.
    second = await buildApp({ db: t.db, config: loadConfig({ DATABASE_URL: 'unused' }) });
  });
  afterAll(async () => {
    await second.close();
    await t.close();
  });

  // Another email each time: wrong passwords for one account have a limit too (D-451).
  let n = 0;
  const login = (app: typeof second, remoteAddress = '203.0.113.7') =>
    app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: `nobody${n++}@example.com`, password: 'wrong password' },
      remoteAddress,
    });

  it('counts logins on two copies together', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await login(i % 2 ? second : t.app)).statusCode);
    expect(codes).toEqual([...Array(10).fill(401), 429, 429]);
    // Someone else, and another route, are not affected.
    expect((await login(second, '203.0.113.8')).statusCode).toBe(401);
    const signup = await second.inject({
      method: 'POST',
      url: '/api/auth/signup',
      headers: { origin: ORIGIN },
      payload: {},
      remoteAddress: '203.0.113.7',
    });
    expect(signup.statusCode).toBe(400);
  });

  it('tells the visitor when to try again, and stores no IP address', async () => {
    const res = await login(second);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(60);
    const rows = await t.db.select().from(rateLimits);
    expect(JSON.stringify(rows)).not.toContain('203.0.113');
  });

  it('keeps the general limit in memory: ordinary requests write nothing', async () => {
    const before = (await t.db.select().from(rateLimits)).length;
    const res = await second.inject({ method: 'GET', url: '/health', remoteAddress: '9.9.9.9' });
    expect(res.headers['x-ratelimit-remaining']).toBe('299');
    expect((await t.db.select().from(rateLimits)).length).toBe(before);
  });

  it('counts hits at the same moment one by one', async () => {
    const hits = await Promise.all(Array.from({ length: 20 }, () => countHit(t.db, 'k', 60_000)));
    expect(hits.map((h) => h.current).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
  });

  it('starts again after the window, and throws finished counters away', async () => {
    const past = new Date(Date.now() - 1000);
    await t.db.insert(rateLimits).values({ key: 'finished', hits: 3, resetsAt: past });
    await t.db.update(rateLimits).set({ resetsAt: past }).where(eq(rateLimits.key, 'k'));
    expect(await countHit(t.db, 'k', 60_000)).toMatchObject({ current: 1 });
    expect(await t.db.select().from(rateLimits).where(eq(rateLimits.key, 'finished'))).toEqual([]);
  });
});
