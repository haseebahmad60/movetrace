import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canRemind,
  forgetReminder,
  refreshReminder,
  setReminder,
  turnOffReminder,
} from '../src/account/reminder';
import { logOut } from '../src/account/login';
import { loggedInAs, resetSyncForTests, setSignedIn } from '../src/account/sync';
import { db } from '../src/data/db';
import { setScopeAccount } from '../src/data/scope';
import { DEMO_ACCOUNT } from '../src/games/demo-file';
import { pref, setPref } from '../src/settings/prefs';

/* The browser's side of the daily reminder (D-615). */

const KEY = 'key-of-the-server';
let permission: NotificationPermission;
let answer: NotificationPermission;
/** What was asked of the server. */
let calls: { method: string; path: string; body?: Record<string, unknown> }[];
/** The answer to a request that turns it on. */
let status: number;
/** The browser's address for messages, and the key it takes them from. */
let subscribed: string | null;
let broken: boolean;
let updates: string[];
let next: EventTarget & { state: string };

const registration = {
  active: {} as object | null,
  installing: null as typeof next | null,
  waiting: null,
  update: async () => {
    updates.push('asked');
  },
  pushManager: {
    getSubscription: async () => subscribed && { unsubscribe: async () => (subscribed = null) },
    subscribe: async ({ applicationServerKey: key }: { applicationServerKey: string }) => {
      if (broken) throw new DOMException('Registration failed - push service error', 'AbortError');
      if (subscribed && subscribed !== key)
        throw new DOMException('Another key', 'InvalidStateError');
      subscribed = key;
      const keys = { p256dh: 'p', auth: 'a' };
      return { toJSON: () => ({ endpoint: 'https://push.test/1', expirationTime: null, keys }) };
    },
  },
};
let worker: typeof registration | undefined;

beforeEach(async () => {
  permission = 'default';
  answer = 'granted';
  calls = [];
  status = 204;
  subscribed = null;
  broken = false;
  updates = [];
  worker = registration;
  registration.installing = null;
  next = Object.assign(new EventTarget(), { state: 'installing' });
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => saved.set(k, v),
    removeItem: (k: string) => saved.delete(k),
  });
  vi.stubGlobal('window', { PushManager: class {}, Notification: class {} });
  vi.stubGlobal('navigator', {
    onLine: true,
    serviceWorker: { getRegistration: async () => worker },
  });
  vi.stubGlobal('Notification', {
    get permission() {
      return permission;
    },
    requestPermission: async () => (permission = answer),
  });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init.method!, path: url, ...(body && { body }) });
    if (init.method === 'GET') return new Response(JSON.stringify({ key: KEY }));
    if (status === 204) return new Response(null, { status });
    return new Response(JSON.stringify({ error: 'Not now' }), { status });
  });
  resetSyncForTests();
  await db.delete();
  await db.open();
  setScopeAccount('Tester');
});
afterEach(() => {
  resetSyncForTests();
  vi.unstubAllGlobals();
});

const sent = () => calls.filter((c) => c.method === 'PUT').map((c) => c.body);

describe('turning it on', () => {
  it('asks the browser, and tells the server where, when and for which account', async () => {
    await setReminder('18');
    expect(sent()).toEqual([
      {
        endpoint: 'https://push.test/1',
        p256dh: 'p',
        auth: 'a',
        hour: 18,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        account: 'tester',
        first: true,
      },
    ]);
    expect(subscribed).toBe(KEY);
    expect(pref('reminder')).toBe('18');
    // Another hour is no reason for another first message.
    await setReminder('9');
    expect(sent()[1]).toMatchObject({ hour: 9, first: false });
    expect(pref('reminder')).toBe('9');
  });

  it('stays off when the player says no, or the server does', async () => {
    answer = 'denied';
    await expect(setReminder('18')).rejects.toThrow("doesn't let Movetrace show messages");
    expect(calls).toEqual([]);
    answer = 'granted';
    status = 409;
    await expect(setReminder('18')).rejects.toThrow('Not now');
    expect(pref('reminder')).toBe('off');
  });

  it('says what to do when the browser has no message service', async () => {
    broken = true;
    await expect(setReminder('18')).rejects.toThrow('In Brave');
    worker = undefined;
    await expect(setReminder('18')).rejects.toThrow('Reload the page');
    expect(pref('reminder')).toBe('off');
  });

  it('waits for the service worker of this version: an older one shows nothing', async () => {
    registration.installing = next;
    let done = false;
    const on = setReminder('18').then(() => (done = true));
    const goTo = async (state: string) => {
      next.state = state;
      next.dispatchEvent(new Event('statechange'));
      await new Promise((r) => setTimeout(r, 5));
    };
    await goTo('installed');
    await goTo('activating');
    expect([updates.length, done, calls.length]).toEqual([1, false, 0]);
    await goTo('activated');
    await on;
    expect(pref('reminder')).toBe('18');
  });

  it('knows which browsers can', () => {
    expect(canRemind()).toBe(true);
    // Safari on an iPhone, outside the installed app.
    vi.stubGlobal('window', { Notification: class {} });
    expect(canRemind()).toBe(false);
  });
});

describe('keeping it right', () => {
  beforeEach(async () => {
    await setReminder('18');
    calls = [];
    await setSignedIn(true);
  });

  it('tells the server again at every start, with the account that is shown now', async () => {
    setScopeAccount('Other');
    await refreshReminder();
    expect(sent()).toMatchObject([{ hour: 18, account: 'other', first: false }]);
    // All accounts, and the sample games: those are not on the server.
    for (const shown of ['', DEMO_ACCOUNT]) {
      setScopeAccount(shown);
      await refreshReminder();
      expect(sent().at(-1)).toMatchObject({ account: null });
    }
  });

  it('gets a new address when the key of the server has changed', async () => {
    subscribed = 'an older key';
    await refreshReminder();
    expect(subscribed).toBe(KEY);
    expect(sent()).toHaveLength(1);
  });

  it('asks nothing when it is off, or while nobody is logged in', async () => {
    await setSignedIn(false);
    await refreshReminder();
    setPref('reminder', 'off');
    await setSignedIn(true);
    await refreshReminder();
    expect(calls).toEqual([]);
  });

  it('is off when the player took the permission back in the browser', async () => {
    permission = 'denied';
    await refreshReminder();
    expect(pref('reminder')).toBe('off');
    expect(subscribed).toBeNull();
    expect(calls.map((c) => c.method)).toEqual(['DELETE']);
  });
});

describe('turning it off', () => {
  beforeEach(async () => {
    await setReminder('18');
    calls = [];
  });

  it('ends it on both sides, and also without a connection', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await turnOffReminder();
    expect(pref('reminder')).toBe('off');
    expect(subscribed).toBeNull();
  });

  it('goes with a logout, but not with a login that ran out', async () => {
    await setSignedIn(false);
    expect(pref('reminder')).toBe('18');
    await logOut();
    expect(pref('reminder')).toBe('off');
    expect(subscribed).toBeNull();
    // The server drops its part with the login.
    expect(calls.map((c) => c.path)).toEqual(['/api/auth/logout']);
    await forgetReminder();
  });

  it('is not for the next person who logs in here', async () => {
    await loggedInAs({ id: 'ann', email: 'ann@example.com' });
    expect(pref('reminder')).toBe('18');
    await loggedInAs({ id: 'ann', email: 'ann@example.com' });
    expect(pref('reminder')).toBe('18');
    await loggedInAs({ id: 'bob', email: 'bob@example.com' });
    expect(pref('reminder')).toBe('off');
  });
});
