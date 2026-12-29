import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { users } from '../src/db/schema';
import { profileFromIdToken } from '../src/routes/google';
import { createTestApp, signUp } from './helpers';

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: CLIENT_ID,
  GOOGLE_CLIENT_SECRET: 'test-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5173/api/auth/google/callback',
};

/** An unsigned JWT with these claims (the signature part is ignored by design). */
function idToken(claims: Record<string, unknown>) {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${enc({ alg: 'RS256' })}.${enc(claims)}.sig`;
}

const good = {
  iss: 'https://accounts.google.com',
  aud: CLIENT_ID,
  exp: Math.floor(Date.now() / 1000) + 600,
  email_verified: true,
  sub: 'google-123',
  email: 'Player@Gmail.com',
  nonce: 'nonce-1',
};

describe('profileFromIdToken', () => {
  it('reads the Google id and email from a valid token', () => {
    expect(profileFromIdToken(idToken(good), CLIENT_ID, 'nonce-1')).toEqual({
      sub: 'google-123',
      email: 'player@gmail.com',
    });
  });

  it.each([
    ['another app', { aud: 'someone-else' }],
    ['another issuer', { iss: 'https://evil.example' }],
    ['an expired token', { exp: 1 }],
    ['another login attempt', { nonce: 'nonce-2' }],
    ['an unverified email', { email_verified: false }],
  ])('rejects a token for %s', (_, change) => {
    expect(profileFromIdToken(idToken({ ...good, ...change }), CLIENT_ID, 'nonce-1')).toBeNull();
  });

  it('rejects garbage', () => {
    expect(profileFromIdToken('not-a-jwt', CLIENT_ID, 'nonce-1')).toBeNull();
  });
});

describe('Google routes when not configured', () => {
  it('reports Google as off and has no start route', async () => {
    const t = await createTestApp();
    expect((await t.app.inject({ url: '/api/auth/options' })).json()).toEqual({ google: false });
    expect((await t.app.inject({ url: '/api/auth/google/start' })).statusCode).toBe(404);
    await t.close();
  });
});

describe('Google sign-in flow', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    t = await createTestApp(GOOGLE_ENV);
  });
  afterAll(() => t.close());
  afterEach(() => vi.restoreAllMocks());

  async function start() {
    const res = await t.app.inject({ url: '/api/auth/google/start' });
    const state = res.cookies.find((c) => c.name === 'mt_google_state')!;
    return { res, state: state.value.split('.')[0]! };
  }

  function callback(query: string, state?: string) {
    return t.app.inject({
      url: `/api/auth/google/callback?${query}`,
      headers: state ? { cookie: `mt_google_state=${state}.verifier.nonce-1` } : {},
    });
  }

  function googleAnswers(claims: Record<string, unknown>) {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id_token: idToken(claims) }), { status: 200 }),
    );
  }

  it('reports Google as on', async () => {
    expect((await t.app.inject({ url: '/api/auth/options' })).json()).toEqual({ google: true });
  });

  it('redirects to Google with the client id and a state that is also in a cookie', async () => {
    const { res, state } = await start();
    expect(res.statusCode).toBe(302);
    const url = new URL(res.headers.location as string);
    expect(url.host).toBe('accounts.google.com');
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(url.searchParams.get('state')).toBe(state);
  });

  it('refuses a callback whose state does not match the cookie', async () => {
    const { state } = await start();
    const res = await callback(`code=abc&state=wrong`, state);
    expect(res.headers.location).toBe('/#/settings?error=google-state');
    expect(res.cookies.find((c) => c.name === 'mt_session')).toBeUndefined();
  });

  it('creates a passwordless account and logs in', async () => {
    googleAnswers(good);
    const { state } = await start();
    const res = await callback(`code=abc&state=${state}`, state);
    expect(res.headers.location).toBe('/#/settings?signed_in=google');
    const session = res.cookies.find((c) => c.name === 'mt_session')!;
    const me = await t.app.inject({
      url: '/api/auth/me',
      headers: { cookie: `mt_session=${session.value}` },
    });
    expect(me.json().user).toMatchObject({
      email: 'player@gmail.com',
      google: true,
      hasPassword: false,
    });
  });

  it('signs in to the same account the next time', async () => {
    googleAnswers(good);
    const { state } = await start();
    await callback(`code=abc&state=${state}`, state);
    const rows = await t.db.select().from(users).where(eq(users.googleSub, 'google-123'));
    expect(rows).toHaveLength(1);
  });

  it('links Google to an existing account with the same email', async () => {
    const { user } = await signUp(t.app, 'both@example.com');
    googleAnswers({ ...good, sub: 'google-456', email: 'both@example.com' });
    const { state } = await start();
    await callback(`code=abc&state=${state}`, state);
    const [row] = await t.db.select().from(users).where(eq(users.id, user.id));
    expect(row!.googleSub).toBe('google-456');
    // Nobody checked who chose that password (D-450). See attacks.test.ts.
    expect(row!.passwordHash).toBeNull();
  });

  it('sends the user back with an error when Google refuses the code', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }),
    );
    const { state } = await start();
    const res = await callback(`code=bad&state=${state}`, state);
    expect(res.headers.location).toBe('/#/settings?error=google');
  });
});
