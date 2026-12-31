import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '@movetrace/core';
import { db } from '../src/data/db';
import {
  addOtherData,
  changePassword,
  checkLogin,
  deleteAccount,
  getLoginStatus,
  logIn,
  logOut,
  logOutOthers,
  resetLoginForTests,
  syncedText,
} from '../src/account/login';
import { dataOfOtherLogin, getSyncStatus, queueSync, resetSyncForTests } from '../src/account/sync';

/* Who is logged in, as Settings shows it (D-340). */

const ADA = { id: 'u1', email: 'ada@example.com', hasPassword: true, otherSessions: 0 };
const BOB = { id: 'u2', email: 'bob@example.com', hasPassword: true, otherSessions: 2 };

/** The user of the session cookie, or null. */
let session: typeof ADA | null;
/** "down" answers nothing at all, like no internet. */
let network: 'up' | 'down';
let calls: string[];

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const empty = () => new Response(null, { status: 204 });

const server = async (url: string, init: RequestInit) => {
  calls.push(`${init.method} ${url.split('?')[0]}`);
  if (network === 'down') throw new TypeError('Failed to fetch');
  const body = init.body ? JSON.parse(String(init.body)) : {};
  if (url === '/api/auth/login') {
    if (body.password !== 'right') return json({ error: 'Wrong email or password' }, 401);
    session = body.email === ADA.email ? ADA : BOB;
    return json({ user: session });
  }
  if (!session) return json({ error: 'Not logged in' }, 401);
  switch (url.split('?')[0]) {
    case '/api/auth/me':
      return json({ user: session });
    case '/api/auth/logout':
    case '/api/account':
      session = null;
      return empty();
    case '/api/auth/logout-others':
    case '/api/auth/password':
      session = { ...session, otherSessions: 0 };
      return empty();
    case '/api/sync/games':
      return json({ saved: {}, newer: [] });
    case '/api/sync/changes':
      return json({
        accounts: [],
        mistakes: [],
        reviews: [],
        attempts: [],
        settings: { dailyGoal: 5 },
        cursor: '1',
        more: false,
      });
    default:
      return empty();
  }
};

beforeEach(async () => {
  resetSyncForTests();
  resetLoginForTests();
  await Promise.all(db.tables.map((t) => t.clear()));
  session = null;
  network = 'up';
  calls = [];
  vi.stubGlobal('fetch', vi.fn(server));
});
afterEach(() => {
  resetSyncForTests();
  vi.unstubAllGlobals();
});

const login = () => getLoginStatus().login;
const oneGame = async () => {
  await db.games.put({ id: 'chesscom:1', platformGameId: '1', account: 'ada' } as Game);
  await queueSync('game', { gameId: 'chesscom:1' });
};

describe('who is logged in', () => {
  it('is somebody, and sync starts', async () => {
    session = ADA;
    await checkLogin();
    expect(login()).toEqual({ state: 'in', user: ADA });
    expect(getSyncStatus().signedIn).toBe(true);
  });

  it('is nobody, and that is not a login that ended', async () => {
    await checkLogin();
    expect(login()).toEqual({ state: 'out', ended: false });
  });

  it('says so when a login ended, in this visit or before it', async () => {
    session = ADA;
    await checkLogin();
    session = null;
    await checkLogin();
    expect(login()).toEqual({ state: 'out', ended: true });
    // Still true for whoever asks a second later.
    await checkLogin();
    expect(login()).toEqual({ state: 'out', ended: true });

    session = ADA;
    await checkLogin();
    session = null;
    resetLoginForTests();
    await checkLogin();
    expect(login()).toEqual({ state: 'out', ended: true });
    expect(getSyncStatus().signedIn).toBe(false);
  });

  it('is not known without a connection, and the player stays logged in', async () => {
    session = ADA;
    await checkLogin();
    network = 'down';
    await checkLogin();
    expect(login()).toEqual({ state: 'unreachable' });
    expect(getSyncStatus().signedIn).toBe(true);
    network = 'up';
    await checkLogin();
    expect(login().state).toBe('in');
  });
});

describe('logging in and out', () => {
  it('sends what is here, and says it', async () => {
    await oneGame();
    await logIn('login', ADA.email, 'right');
    expect(getLoginStatus()).toEqual({
      login: { state: 'in', user: ADA },
      news: 'Logged in. Saved 1 game to your account.',
    });
  });

  it('refuses a wrong password with the words of the server', async () => {
    await expect(logIn('login', ADA.email, 'wrong')).rejects.toThrow('Wrong email or password');
    expect(login().state).toBe('checking');
  });

  it('is still logged in when only the sync failed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) =>
        url.startsWith('/api/sync') ? json({ error: 'broken' }, 500) : server(url, init),
      ),
    );
    await logIn('login', ADA.email, 'right');
    expect(getLoginStatus()).toMatchObject({ login: { state: 'in' }, news: 'Logged in.' });
    expect(getSyncStatus().error).toMatch(/broken/);
  });

  it('sends what still waits before it logs out', async () => {
    session = ADA;
    await checkLogin();
    await oneGame();
    calls = [];
    await logOut();
    expect(calls.indexOf('POST /api/sync/games')).toBeGreaterThanOrEqual(0);
    expect(calls.at(-1)).toBe('POST /api/auth/logout');
    expect(login()).toEqual({ state: 'out', ended: false });
    expect(getSyncStatus().signedIn).toBe(false);
  });

  it('does not pretend to be logged out when the server never heard of it', async () => {
    session = ADA;
    await checkLogin();
    network = 'down';
    await expect(logOut()).rejects.toThrow();
    expect(login().state).toBe('in');
    expect(getSyncStatus().signedIn).toBe(true);
  });

  it('asks what to do with the games of another account, and can add them', async () => {
    await oneGame();
    await logIn('login', ADA.email, 'right');
    await logOut();
    calls = [];
    await logIn('login', BOB.email, 'right');
    expect(await dataOfOtherLogin()).toBe(ADA.email);
    expect(calls).not.toContain('POST /api/sync/games');
    // "Everything is saved" would be wrong now.
    expect(getLoginStatus().news).toBe('Logged in.');

    await addOtherData();
    expect(calls).toContain('POST /api/sync/games');
    expect(getLoginStatus().news).toBe('Added. Saved 1 game to your account.');
  });
});

describe('changes to the account', () => {
  it('logs out other devices, directly or with a new password', async () => {
    session = BOB;
    await checkLogin();
    await logOutOthers();
    expect(login()).toMatchObject({ user: { otherSessions: 0 } });
    session = BOB;
    await changePassword('old', 'new password');
    expect(login()).toMatchObject({ user: { otherSessions: 0 } });
  });

  it('deletes the account, and keeps what is in this browser for the next one', async () => {
    await oneGame();
    await logIn('login', ADA.email, 'right');
    expect(await db.syncQueue.count()).toBe(0);
    await deleteAccount();
    expect(login()).toEqual({ state: 'out', ended: false });
    expect(await db.games.count()).toBe(1);
    expect((await db.syncQueue.toArray()).map((i) => i.kind)).toContain('game');
  });
});

describe('syncedText', () => {
  const sync = (more: object) => ({
    games: 0,
    progress: 0,
    skipped: 0,
    restored: { mistakes: 0, reviews: 0, attempts: 0, results: false },
    ...more,
  });

  it('says what went where, in numbers a player knows', () => {
    expect(syncedText(sync({ restored: { mistakes: 1240, reviews: 9, attempts: 9 } }))).toBe(
      'Got 1,240 puzzles from your account.',
    );
    expect(syncedText(sync({ games: 1, progress: 12 }))).toBe('Saved 1 game to your account.');
    expect(
      syncedText(sync({ progress: 2, restored: { mistakes: 0, reviews: 1, attempts: 1 } })),
    ).toBe('Got your newest progress from your account. Saved your progress to your account.');
  });

  it('says nothing when nothing was new', () => {
    expect(syncedText(sync({}))).toBe('');
  });
});
