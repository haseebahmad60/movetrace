import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp, rateLimitKey } from '../src/app';
import { loadConfig } from '../src/config';
import { users } from '../src/db/schema';
import { LIMITS } from '../src/limits';
import { MAX_FAILED_LOGINS } from '../src/rate-limit';
import { createTestApp, ORIGIN, signUp } from './helpers';

/*
 * Each test is an attack that worked, or could have, before the security pass (D-450 to
 * D-453, learn note 93). It must keep failing.
 */

const SECRET = 'a-long-shared-secret';
const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: 'test-client',
  GOOGLE_CLIENT_SECRET: 'test-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5173/api/auth/google/callback',
};

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp({ PROXY_SECRET: SECRET, ...GOOGLE_ENV });
});
afterAll(() => t.close());
afterEach(() => vi.restoreAllMocks());

let lastIp = 0;
/** What our own site adds to a request, from a new visitor each time. */
function fromSite() {
  lastIp++;
  return {
    origin: ORIGIN,
    'x-proxy-secret': SECRET,
    'x-client-ip': `203.0.${lastIp >> 8}.${lastIp & 255}`,
  };
}
/** A request from an address of its own, like an attacker with many computers. */
function post(url: string, payload: object, headers: Record<string, string> = {}) {
  return t.app.inject({ method: 'POST', url, headers: { ...fromSite(), ...headers }, payload });
}

const me = (cookie: string) =>
  t.app.inject({ url: '/api/auth/me', headers: { ...fromSite(), cookie } });
const join = (email: string, password?: string) => signUp(t.app, email, password, fromSite());

async function googleLogin(email: string, sub: string) {
  const start = await t.app.inject({ url: '/api/auth/google/start', headers: fromSite() });
  const cookie = start.cookies.find((c) => c.name === 'mt_google_state')!.value;
  const [state, , nonce] = cookie.split('.');
  const claims = {
    iss: 'https://accounts.google.com',
    aud: 'test-client',
    exp: Math.floor(Date.now() / 1000) + 600,
    email_verified: true,
    sub,
    email,
    nonce,
  };
  const token = `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x`;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ id_token: token }));
  const res = await t.app.inject({
    url: `/api/auth/google/callback?code=abc&state=${state}`,
    headers: { ...fromSite(), cookie: `mt_google_state=${cookie}` },
  });
  const session = res.cookies.find((c) => c.name === 'mt_session')!.value;
  return { cookie: `mt_session=${session}`, location: res.headers.location };
}

describe('taking an email address before its owner comes', () => {
  it('locks the squatter out once the owner signs in with Google', async () => {
    const email = 'victim@example.com';
    const squatter = await join(email, 'squatter password');
    const owner = await googleLogin(email, 'google-victim');
    expect(owner.location).toBe('/#/settings?signed_in=google&password=removed');

    expect((await me(squatter.cookie)).statusCode).toBe(401);
    const login = await post('/api/auth/login', { email, password: 'squatter password' });
    expect(login.statusCode).toBe(401);
    expect((await me(owner.cookie)).json().user).toMatchObject({ hasPassword: false });
  });

  it('leaves a password alone that the owner set after signing in with Google', async () => {
    const { cookie } = await googleLogin('owner@example.com', 'google-owner');
    const next = 'my own password 1';
    expect((await post('/api/auth/password', { next }, { cookie })).statusCode).toBe(204);
    const again = await googleLogin('owner@example.com', 'google-owner');
    expect(again.location).toBe('/#/settings?signed_in=google');
    expect((await me(cookie)).statusCode).toBe(200);
    expect((await me(again.cookie)).json().user).toMatchObject({ hasPassword: true });
  });
});

describe('guessing passwords from many addresses', () => {
  const guess = (email: string, password = 'wrong password') =>
    post('/api/auth/login', { email, password });

  it('stops after a number of wrong passwords for one email, also for the right one', async () => {
    await join('target@example.com', 'the right password');
    for (let i = 0; i < MAX_FAILED_LOGINS; i++)
      expect((await guess('target@example.com')).statusCode).toBe(401);
    const right = await guess('target@example.com', 'the right password');
    expect(right.statusCode).toBe(429);
    expect(Number(right.headers['retry-after'])).toBeGreaterThan(0);
    // Nobody else is affected.
    expect((await guess('another@example.com')).statusCode).toBe(401);
  });

  it('does the same for an email without an account, so it tells nothing', async () => {
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) await guess('nobody@example.com');
    expect((await guess('nobody@example.com')).statusCode).toBe(429);
  });

  it('forgets the wrong ones after a right one', async () => {
    await join('clumsy@example.com', 'the right password');
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < MAX_FAILED_LOGINS - 1; i++) await guess('clumsy@example.com');
      expect((await guess('clumsy@example.com', 'the right password')).statusCode).toBe(200);
    }
  });

  it('counts guesses of the current password on a stolen session too', async () => {
    const { cookie } = await join('stolen@example.com', 'the right password');
    const change = (current: string) =>
      post('/api/auth/password', { current, next: 'taken over now' }, { cookie });
    for (let i = 0; i < MAX_FAILED_LOGINS; i++)
      expect((await change(`guess ${i}`)).statusCode).toBe(401);
    expect((await change('the right password')).statusCode).toBe(429);
  });

  it('refuses the passwords attackers try first', async () => {
    for (const password of ['1234567890', 'Password123', 'aaaaaaaaaaaa', 'easy@example.com']) {
      const res = await post('/api/auth/signup', { email: 'easy@example.com', password });
      expect([password, res.statusCode]).toEqual([password, 400]);
    }
  });

  it('counts one home or server with thousands of IPv6 addresses as one', () => {
    expect(rateLimitKey('2001:db8:1:2:aaaa::1')).toBe(rateLimitKey('2001:DB8:1:2:bbbb:1:2:3'));
    expect(rateLimitKey('2001:db8:1:2::1')).not.toBe(rateLimitKey('2001:db8:1:3::1'));
    expect(rateLimitKey('2001:db8::1')).toBe(rateLimitKey('2001:db8:0:0:5::'));
    expect(rateLimitKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(rateLimitKey('203.0.113.7')).toBe('203.0.113.7');
  });
});

const game = (id: string, more: object = {}) => ({
  platformGameId: id,
  url: `https://www.chess.com/game/live/${id}`,
  playedAt: 1_700_000_000_000,
  timeControl: '600',
  timeClass: 'rapid',
  color: 'white',
  result: 'loss',
  opponent: 'rival',
  openingEco: null,
  analyzedAt: 1_700_000_100_000,
  mistakes: [
    {
      ply: 20,
      fenBefore: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      playedUci: 'f3e5',
      playedSan: 'Nxe5',
      bestUci: 'f1b5',
      winBefore: 55,
      winAfter: 20,
      kind: 'blunder',
      phase: 'opening',
      clockSeconds: 300,
      positionKey: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -',
      structureKey: 'pppp1ppp/8/4p3/4P3/8/PPPP1PPP',
      motifs: [],
    },
  ],
  ...more,
});
const upload = (cookie: string, username: string, games: object[]) =>
  post('/api/sync/games', { account: { platform: 'chesscom', username }, games }, { cookie });

describe('bad data from a logged-in user', () => {
  let cookie: string;
  beforeAll(async () => {
    cookie = (await join('mallory@example.com')).cookie;
  });

  it.each([
    ['a link that runs code', { url: 'javascript:alert(document.cookie)' }],
    ['a link without encryption', { url: 'http://www.chess.com/game/live/1' }],
    ['a date that does not exist', { playedAt: Number.MAX_SAFE_INTEGER }],
    ['text that Postgres cannot store', { opponent: 'a\u0000b' }],
  ])('refuses %s', async (_, more) => {
    const res = await upload(cookie, 'mallory', [game('1', more)]);
    expect(res.statusCode).toBe(400);
  });

  it('never touches another player, whatever id is sent', async () => {
    const alice = await join('alice@example.com');
    expect((await upload(alice.cookie, 'alice', [game('77')])).statusCode).toBe(200);
    const attempt = {
      clientId: 1,
      puzzleId: 'chesscom:77:20',
      solved: true,
      secondsTaken: 5,
      attemptedAt: 1_700_000_200_000,
    };
    const res = await post('/api/sync/progress', { reviews: [], attempts: [attempt] }, { cookie });
    expect(res.json()).toMatchObject({ saved: 0, skippedIds: [1] });
    // A made-up cursor for Alice's account gives Mallory only his own rows.
    const start = [-1, '00000000-0000-0000-0000-000000000000'];
    const cursor = Buffer.from(
      JSON.stringify({ userId: alice.user.id, mistakes: start, reviews: start, attempts: start }),
    ).toString('base64url');
    const changes = await t.app.inject({
      url: `/api/sync/changes?cursor=${cursor}`,
      headers: { ...fromSite(), cookie },
    });
    expect(changes.json().mistakes).toEqual([]);
    const removed = await t.app.inject({
      method: 'DELETE',
      url: '/api/sync/accounts/alice',
      headers: { ...fromSite(), cookie },
    });
    expect(removed.json()).toEqual({ games: [] });
  });

  it('treats SQL in a name as text', async () => {
    const name = "x'; drop table users; --";
    expect((await upload(cookie, name, [game('5')])).statusCode).toBe(200);
    expect(
      await t.db.select().from(users).where(eq(users.email, 'mallory@example.com')),
    ).toHaveLength(1);
  });

  it('lets no account fill the database', async () => {
    const small = await buildApp({
      db: t.db,
      config: loadConfig({ DATABASE_URL: 'unused' }),
      limits: { ...LIMITS, games: 2, attempts: 1 },
    });
    const { cookie } = await join('hoarder@example.com');
    const send = (url: string, payload: object) =>
      small.inject({ method: 'POST', url, headers: { origin: ORIGIN, cookie }, payload });
    const games = (...ids: string[]) =>
      send('/api/sync/games', {
        account: { platform: 'chesscom', username: 'hoarder' },
        games: ids.map((id) => game(id)),
      });
    const attempt = (attemptedAt: number) =>
      send('/api/sync/progress', {
        reviews: [],
        attempts: [{ puzzleId: 'chesscom:1:20', solved: true, secondsTaken: 1, attemptedAt }],
      });
    expect((await games('1')).statusCode).toBe(200);
    expect((await attempt(1)).statusCode).toBe(200);
    expect((await attempt(2)).statusCode).toBe(413);
    expect((await games('2')).statusCode).toBe(200);
    expect((await games('3')).statusCode).toBe(413);
    await small.close();
  });
});

describe('what an answer allows a browser to do', () => {
  it('is never kept, shown in a frame, or read as a page', async () => {
    const { cookie } = await join('headers@example.com');
    for (const res of [
      await me(cookie),
      await t.app.inject({ url: '/nothing-here', headers: fromSite() }),
    ])
      expect(res.headers).toMatchObject({
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      });
  });
});
