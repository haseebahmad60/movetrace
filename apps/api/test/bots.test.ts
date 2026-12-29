import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { sessions, users } from '../src/db/schema';
import { isLeakedPassword } from '../src/leaked';
import { LIMITS } from '../src/limits';
import { MAX_REFUSALS, ProbeGuard } from '../src/probes';
import { createTestApp, ORIGIN, signUp } from './helpers';

/*
 * What an AI attack tool or a bot does, step by step (D-540 to D-545, learn note 107): read
 * the code, list every address, go around the front door, and try fast and often.
 */

const SECRET = 'a-long-shared-secret';
type Test = Awaited<ReturnType<typeof createTestApp>>;

let lastIp = 0;
/** Headers as our own site sends them, from a new visitor each time. */
const fromSite = (cookie = '', ip = `198.51.${++lastIp >> 8}.${lastIp & 255}`) => ({
  origin: ORIGIN,
  'x-proxy-secret': SECRET,
  'x-client-ip': ip,
  cookie,
});

/** Everything the API answers, collected while it starts, so a new route can't be forgotten. */
const PUBLIC = [
  'GET /health',
  'GET /api/auth/options',
  'POST /api/auth/signup',
  'POST /api/auth/login',
  'POST /api/auth/logout',
  'GET /api/auth/google/start',
  'GET /api/auth/google/callback',
];
const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: 'test-client',
  GOOGLE_CLIENT_SECRET: 'test-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5173/api/auth/google/callback',
};

let t: Test;
beforeAll(async () => {
  t = await createTestApp({ PROXY_SECRET: SECRET, ...GOOGLE_ENV });
  await t.app.ready();
});
afterAll(() => t.close());
afterEach(() => vi.restoreAllMocks());

/** "POST /api/auth/login" for every route. */
function routes(): string[] {
  const found: string[] = [];
  const stack: string[] = [];
  for (const line of t.app.printRoutes({ commonPrefix: false }).split('\n')) {
    const m = /^((?:│ {3}| {4})*)(?:├── |└── )(\S*) ?(?:\((.*)\))?/.exec(line);
    if (!m) continue;
    const depth = m[1]!.length / 4;
    stack.length = depth;
    stack.push(m[2]!);
    for (const method of m[3]?.split(', ') ?? [])
      if (method !== 'HEAD') found.push(`${method} ${stack.join('')}`);
  }
  return found;
}

describe('trying every address', () => {
  it('needs a login everywhere but on the public list', async () => {
    const all = routes();
    expect(all.length).toBeGreaterThan(14);
    expect(all).toEqual(expect.arrayContaining(PUBLIC));
    for (const route of all.filter((r) => !PUBLIC.includes(r))) {
      const [method, url] = route.split(' ') as ['GET', string];
      for (const cookie of ['', 'mt_session=made-up', `mt_session=${'A'.repeat(43)}`]) {
        const res = await t.app.inject({ method, url, headers: fromSite(cookie) });
        expect([route, res.statusCode]).toEqual([route, 401]);
      }
    }
  });

  it('is forwarded by Cloudflare only where a route exists', () => {
    const file = new URL('../../web/public/_routes.json', import.meta.url);
    const { include, exclude } = JSON.parse(readFileSync(fileURLToPath(file), 'utf8')) as {
      include: string[];
      exclude: string[];
    };
    expect(exclude).toEqual([]);
    const forwarded = (path: string) =>
      include.some((p) => (p.endsWith('*') ? path.startsWith(p.slice(0, -1)) : path === p));
    for (const route of routes()) {
      const path = route.split(' ')[1]!;
      expect([path, forwarded(path)]).toEqual([path, path !== '/health']);
    }
    for (const junk of ['/api/', '/api/.env', '/api/admin', '/api/v1/users', '/wp-login.php'])
      expect([junk, forwarded(junk)]).toEqual([junk, false]);
  });
});

describe('going around the front door', () => {
  it('gets nothing from the API without the secret of our own site', async () => {
    const { cookie } = await signUp(t.app, 'direct@example.com', undefined, fromSite());
    for (const headers of [{ cookie }, { ...fromSite(cookie), 'x-proxy-secret': 'guess' }]) {
      const res = await t.app.inject({ url: '/api/auth/me', headers });
      expect(res.statusCode).toBe(403);
      expect(res.body).not.toContain('direct@example.com');
    }
    expect((await t.app.inject({ url: '/health' })).statusCode).toBe(200);
  });

  it('does not make the API read a large body before it knows who sends it', async () => {
    const big = 'x'.repeat(100_000);
    const send = (url: string, cookie = '') =>
      t.app.inject({
        method: 'POST',
        url,
        headers: { ...fromSite(cookie), 'content-type': 'application/json' },
        // Broken JSON: reading it would answer 400.
        payload: `{"a":"${big}`,
      });
    expect((await send('/api/sync/games')).statusCode).toBe(401);
    expect((await send('/api/auth/login')).statusCode).toBe(413);
    expect((await send('/api/auth/signup')).statusCode).toBe(413);
  });
});

describe('trying fast and often', () => {
  const ask = (ip: string, url: string) => t.app.inject({ url, headers: fromSite('', ip) });

  it('pauses an address that keeps sending requests our site never sends', async () => {
    const ip = '192.0.2.1';
    for (let i = 0; i < MAX_REFUSALS; i++)
      expect((await ask(ip, `/api/auth/guess-${i}`)).statusCode).toBe(404);
    const paused = await ask(ip, '/api/auth/options');
    expect(paused.statusCode).toBe(429);
    expect(Number(paused.headers['retry-after'])).toBeGreaterThan(0);
    expect((await ask('192.0.2.2', '/api/auth/options')).statusCode).toBe(200);
  });

  it('never pauses a visitor who is just not logged in', async () => {
    for (let i = 0; i < MAX_REFUSALS + 5; i++)
      expect((await ask('192.0.2.3', '/api/auth/me')).statusCode).toBe(401);
  });

  it('ends the pause, and forgets old refusals', () => {
    const guard = new ProbeGuard();
    const start = 1_000_000;
    for (let i = 0; i < MAX_REFUSALS; i++) guard.refused('a', start);
    expect(guard.secondsLeft('a', start)).toBe(900);
    expect(guard.secondsLeft('a', start + 900_001)).toBe(0);
    for (let i = 0; i < MAX_REFUSALS - 1; i++) guard.refused('b', start);
    guard.refused('b', start + 600_001);
    expect(guard.secondsLeft('b', start + 600_001)).toBe(0);
  });

  it('stops new accounts from everywhere together, but not log-ins', async () => {
    const small = await createTestApp({}, { ...LIMITS, signupsPerHour: 2 });
    await signUp(small.app, 'one@example.com');
    await signUp(small.app, 'two@example.com');
    const post = (url: string, email: string) =>
      small.app.inject({
        method: 'POST',
        url,
        headers: { origin: ORIGIN },
        payload: { email, password: 'correct horse 1' },
      });
    expect((await post('/api/auth/signup', 'three@example.com')).statusCode).toBe(503);
    expect((await post('/api/auth/login', 'one@example.com')).statusCode).toBe(200);
    await small.close();
  });

  it('takes no new accounts when the database is nearly full', async () => {
    const full = await createTestApp({}, { ...LIMITS, databaseBytes: 1 });
    await expect(signUp(full.app, 'late@example.com')).rejects.toThrow('503');
    await full.close();
  });
});

describe('passwords that leaked elsewhere', () => {
  // SHA-1 of "password": 5BAA6 1E4C9B93F3F0682250B6CF8331B7EE68FD8
  const answer = (body: string) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(body));

  it('are found, and only five characters of a hash leave the server', async () => {
    const fetched = answer(
      '0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:9',
    );
    expect(await isLeakedPassword('password')).toBe(true);
    expect(await isLeakedPassword('something else')).toBe(false);
    expect(String(fetched.mock.calls[0]![0])).toBe('https://api.pwnedpasswords.com/range/5BAA6');
  });

  it('ignores the made-up rows, and lets people in when the service is down', async () => {
    answer('1E4C9B93F3F0682250B6CF8331B7EE68FD8:0');
    expect(await isLeakedPassword('password')).toBe(false);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('down'));
    expect(await isLeakedPassword('password')).toBe(false);
  });

  it('are refused at sign-up', async () => {
    const strict = await createTestApp({ CHECK_LEAKED_PASSWORDS: 'true' });
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha1').update('correct horse 1').digest('hex').toUpperCase();
    answer(`${hash.slice(5)}:3`);
    await expect(signUp(strict.app, 'leaked@example.com')).rejects.toThrow(/400.*leaked/);
    await strict.close();
  });
});

describe('a stolen login', () => {
  const send = (method: 'POST' | 'DELETE', url: string, cookie: string, payload?: object) =>
    t.app.inject({ method, url, headers: fromSite(cookie), ...(payload && { payload }) });
  const makeOld = (userId: string) =>
    t.db
      .update(sessions)
      .set({ createdAt: new Date(Date.now() - 3_600_000) })
      .where(eq(sessions.userId, userId));

  it('can not delete the account without the password', async () => {
    const { cookie } = await signUp(t.app, 'keep@example.com', 'my own password 1', fromSite());
    expect((await send('DELETE', '/api/account', cookie)).statusCode).toBe(401);
    const wrong = await send('DELETE', '/api/account', cookie, { password: 'a wild guess' });
    expect(wrong.statusCode).toBe(401);
    const right = await send('DELETE', '/api/account', cookie, { password: 'my own password 1' });
    expect(right.statusCode).toBe(204);
  });

  it('can not delete a Google account or give it a password, unless the login is new', async () => {
    const { cookie, user } = await signUp(t.app, 'g@example.com', undefined, fromSite());
    await t.db.update(users).set({ passwordHash: null }).where(eq(users.id, user.id));
    await makeOld(user.id);
    const next = { next: 'a password of the thief' };
    expect((await send('POST', '/api/auth/password', cookie, next)).statusCode).toBe(403);
    expect((await send('DELETE', '/api/account', cookie)).statusCode).toBe(403);
    await t.db.update(sessions).set({ createdAt: new Date() }).where(eq(sessions.userId, user.id));
    expect((await send('DELETE', '/api/account', cookie)).statusCode).toBe(204);
  });
});

describe('tampering with the Google login', () => {
  it('needs the secret verifier and the nonce of the browser that started', async () => {
    const start = await t.app.inject({ url: '/api/auth/google/start', headers: fromSite() });
    const url = new URL(start.headers.location as string);
    const cookie = start.cookies.find((c) => c.name === 'mt_google_state')!.value;
    const [state, verifier, nonce] = cookie.split('.');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.search).not.toContain(verifier);

    const claims = (over: object) =>
      `x.${Buffer.from(
        JSON.stringify({
          iss: 'https://accounts.google.com',
          aud: 'test-client',
          exp: Date.now() / 1000 + 600,
          email_verified: true,
          sub: 'g-1',
          email: 'pkce@example.com',
          ...over,
        }),
      ).toString('base64url')}.x`;
    const back = () =>
      t.app.inject({
        url: `/api/auth/google/callback?code=abc&state=${state}`,
        headers: fromSite(`mt_google_state=${cookie}`),
      });
    // A token made for another login attempt.
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ id_token: claims({ nonce: 'other' }) }),
    );
    expect((await back()).headers.location).toBe('/#/settings?error=google');
    const fetched = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({ id_token: claims({ nonce }) }));
    expect((await back()).headers.location).toBe('/#/settings?signed_in=google');
    const sent = fetched.mock.lastCall![1]!.body as URLSearchParams;
    expect(sent.get('code_verifier')).toBe(verifier);
  });
});
