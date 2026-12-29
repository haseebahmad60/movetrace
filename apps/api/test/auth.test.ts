import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { sessions, users } from '../src/db/schema';
import { createSession } from '../src/auth';
import { createTestApp, ORIGIN, signUp } from './helpers';

describe('auth routes', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  const post = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
    t.app.inject({
      method: 'POST',
      url,
      payload: payload as object,
      headers: { origin: ORIGIN, ...headers },
    });

  it('signs up, sets an httpOnly session cookie, and /me returns the user', async () => {
    const res = await post('/api/auth/signup', {
      email: 'A@Example.com',
      password: 'long enough 1',
    });
    expect(res.statusCode).toBe(201);
    const cookie = res.cookies.find((c) => c.name === 'mt_session')!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Lax');

    const me = await t.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: `mt_session=${cookie.value}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe('a@example.com');
  });

  it('stores an argon2 hash, never the password', async () => {
    const [u] = await t.db.select().from(users);
    expect(u!.passwordHash).toMatch(/^\$argon2id\$/);
    expect(u!.passwordHash).not.toContain('long enough 1');
  });

  it('stores a hash of the session token, not the token', async () => {
    const res = await post('/api/auth/login', {
      email: 'a@example.com',
      password: 'long enough 1',
    });
    const token = res.cookies.find((c) => c.name === 'mt_session')!.value;
    const rows = await t.db.select().from(sessions);
    expect(rows.map((r) => r.id)).not.toContain(token);
  });

  it('rejects a duplicate email with 409', async () => {
    const res = await post('/api/auth/signup', {
      email: 'a@example.com',
      password: 'long enough 1',
    });
    expect(res.statusCode).toBe(409);
  });

  it('rejects a bad body with 400 and says what is wrong', async () => {
    const res = await post('/api/auth/signup', { email: 'not-an-email', password: 'short' });
    expect(res.statusCode).toBe(400);
    const paths = res.json().issues.map((i: { path: string }) => i.path);
    expect(paths).toEqual(expect.arrayContaining(['email', 'password']));
    expect(res.body).not.toMatch(/stack|\.ts:\d/); // no stack trace
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await post('/api/auth/login', {
      email: 'a@example.com',
      password: 'wrong password',
    });
    const unknown = await post('/api/auth/login', {
      email: 'nobody@example.com',
      password: 'wrong password',
    });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
  });

  it('/me without a cookie is 401', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(res.statusCode).toBe(401);
  });

  it('logout deletes the session so the cookie stops working', async () => {
    const { cookie } = await signUp(t.app, 'out@example.com');
    const out = await post('/api/auth/logout', {}, { cookie });
    expect(out.statusCode).toBe(204);
    const me = await t.app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });

  it('blocks a POST from another site (CSRF origin check)', async () => {
    const res = await post(
      '/api/auth/login',
      { email: 'a@example.com', password: 'long enough 1' },
      { origin: 'https://evil.example' },
    );
    expect(res.statusCode).toBe(403);
  });

  it('clears expired sessions at each login, so no daily job is needed (D-262)', async () => {
    const [user] = await t.db.select().from(users);
    const old = { userId: user!.id, expiresAt: new Date(Date.now() - 1000) };
    await t.db.insert(sessions).values([
      { ...old, id: 'expired-1' },
      { ...old, id: 'expired-2' },
    ]);
    await createSession(t.db, user!.id, 30);
    const left = await t.db.select().from(sessions);
    expect(left.some((x) => x.id.startsWith('expired'))).toBe(false);
    expect(left.length).toBeGreaterThan(1); // the live ones stay
  });

  it('rate limits login attempts', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await post(
        '/api/auth/login',
        { email: 'x@example.com', password: 'wrong password' },
        { 'x-forwarded-for': '1.2.3.4' },
      );
      codes.push(res.statusCode);
    }
    expect(codes).toContain(429);
  });
});

describe('account settings', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  const send = (method: 'POST' | 'DELETE', url: string, cookie: string, payload?: object) =>
    t.app.inject({ method, url, payload, headers: { origin: ORIGIN, cookie } });

  it('changes the password only with the current one', async () => {
    const { cookie } = await signUp(t.app, 'pw@example.com', 'first password 1');
    const wrong = await send('POST', '/api/auth/password', cookie, {
      current: 'not it at all',
      next: 'second password 2',
    });
    expect(wrong.statusCode).toBe(401);
    const ok = await send('POST', '/api/auth/password', cookie, {
      current: 'first password 1',
      next: 'second password 2',
    });
    expect(ok.statusCode).toBe(204);
    const login = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'pw@example.com', password: 'second password 2' },
    });
    expect(login.statusCode).toBe(200);
  });

  it('signs out other browsers when the password changes, but not this one (D-197)', async () => {
    const { cookie } = await signUp(t.app, 'two@example.com', 'first password 1');
    const other = await signUp(t.app, 'someone@example.com', 'first password 1');
    const login = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'two@example.com', password: 'first password 1' },
    });
    const elsewhere = String(login.headers['set-cookie']).split(';')[0]!;
    const me = async (c: string) =>
      (await t.app.inject({ url: '/api/auth/me', headers: { cookie: c } })).statusCode;
    expect(await me(elsewhere)).toBe(200);

    await send('POST', '/api/auth/password', cookie, {
      current: 'first password 1',
      next: 'second password 2',
    });
    expect(await me(elsewhere)).toBe(401);
    expect(await me(cookie)).toBe(200);
    expect(await me(other.cookie)).toBe(200);
  });

  it('deletes the account and logs out', async () => {
    const { cookie, user } = await signUp(t.app, 'gone@example.com');
    const res = await send('DELETE', '/api/account', cookie, {
      password: 'correct horse 1',
    });
    expect(res.statusCode).toBe(204);
    expect(await t.db.select().from(users).where(eq(users.id, user.id))).toHaveLength(0);
    const me = await t.app.inject({ url: '/api/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });

  it('needs a login for both', async () => {
    expect((await send('DELETE', '/api/account', '')).statusCode).toBe(401);
  });

  it('logs out every other browser, and says how many there are (D-343)', async () => {
    const email = 'many@example.com';
    const laptop = (await signUp(t.app, email, 'first password 1')).cookie;
    const logIn = async () => {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email, password: 'first password 1' },
        headers: { origin: ORIGIN },
      });
      return `mt_session=${res.cookies.find((c) => c.name === 'mt_session')!.value}`;
    };
    const me = (cookie: string) =>
      t.app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });

    expect((await me(laptop)).json().user.otherSessions).toBe(0);
    const phone = await logIn();
    const school = await logIn();
    expect((await me(laptop)).json().user.otherSessions).toBe(2);

    expect((await send('POST', '/api/auth/logout-others', laptop)).statusCode).toBe(204);
    expect((await me(phone)).statusCode).toBe(401);
    expect((await me(school)).statusCode).toBe(401);
    expect((await me(laptop)).json().user.otherSessions).toBe(0);
  });

  it('logging out other browsers needs a login', async () => {
    expect((await send('POST', '/api/auth/logout-others', '')).statusCode).toBe(401);
  });
});
