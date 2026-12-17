import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { originVerdict } from '../src/app';
import { createTestApp, ORIGIN, signUp } from './helpers';

/** The CSRF check on state-changing requests (decision D-063). */
describe('CSRF origin check', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = (await signUp(t.app, 'csrf@example.com')).cookie;
  });
  afterAll(() => t.close());

  const putGoal = (headers: Record<string, string>) =>
    t.app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: { cookie, ...headers },
      payload: { dailyGoal: 10 },
    });

  it('allows the application origin', async () => {
    expect((await putGoal({ origin: ORIGIN })).statusCode).toBe(204);
    expect((await putGoal({ origin: ORIGIN, 'sec-fetch-site': 'same-origin' })).statusCode).toBe(
      204,
    );
  });

  it('refuses an untrusted origin, and the "null" origin', async () => {
    const evil = await putGoal({ origin: 'https://evil.example' });
    expect(evil.statusCode).toBe(403);
    expect(evil.json().error).toMatch(/unknown origin/);
    expect((await putGoal({ origin: 'null' })).statusCode).toBe(403);
  });

  it('refuses a request with no Origin header (fail closed)', async () => {
    const res = await putGoal({});
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toMatch(/without an Origin/);
  });

  it('uses fetch metadata: same-origin without Origin passes, cross-site never does', async () => {
    expect((await putGoal({ 'sec-fetch-site': 'same-origin' })).statusCode).toBe(204);
    expect((await putGoal({ 'sec-fetch-site': 'same-site' })).statusCode).toBe(403);
    expect((await putGoal({ 'sec-fetch-site': 'none' })).statusCode).toBe(403);
    expect((await putGoal({ origin: ORIGIN, 'sec-fetch-site': 'cross-site' })).statusCode).toBe(
      403,
    );
  });

  it('does not check reads', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/sync/state', headers: { cookie } });
    expect(res.statusCode).toBe(200);
  });

  it('still requires a login after passing the origin check', async () => {
    const res = await t.app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: { origin: ORIGIN },
      payload: { dailyGoal: 10 },
    });
    expect(res.statusCode).toBe(401);
  });

  it('the rule on its own', () => {
    const config = { ALLOWED_ORIGINS: [ORIGIN] };
    expect(originVerdict(ORIGIN, undefined, config)).toBeNull();
    expect(originVerdict(undefined, undefined, config)).not.toBeNull();
    expect(originVerdict('https://evil.example', 'same-origin', config)).not.toBeNull();
  });
});
