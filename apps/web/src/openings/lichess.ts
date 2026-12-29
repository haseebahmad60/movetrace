import { useSyncExternalStore } from 'react';
import {
  explorerUrl,
  parseReference,
  type ExplorerQuery,
  type ReferencePosition,
} from '@movetrace/core';
import { reportError } from '../errors';

/*
 * Lichess's opening explorer, asked straight from the browser (decision D-101).
 *
 * Lichess wants a login for its players' games, so the player connects their own free
 * account. Master games answered without one when this was built (Dec 23, 2026), although
 * the API docs list a login for both. So we ask, and offer the login when Lichess says 401. The login is OAuth with PKCE, made for apps without a server: no client secret,
 * and any client id is allowed. We ask for no permissions at all, so the token can only
 * read public data. It stays in this browser and is sent only to Lichess.
 */

const LICHESS = 'https://lichess.org';
const CLIENT_ID = 'movetrace';
const TOKEN_KEY = 'movetrace:lichess-token';
const LOGIN_KEY = 'movetrace:lichess-login';
/** A login that was started and never finished is forgotten after this. */
const LOGIN_MAX_AGE_MS = 15 * 60_000;

function readStore(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStore(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Private mode: the login lasts until the tab closes.
  }
}

// ---------------------------------------------------------------------------
// The token and the last login problem, as React state.

let token: string | null = typeof localStorage === 'undefined' ? null : readStore(TOKEN_KEY);
let loginError: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

function setToken(value: string | null, error: string | null = null) {
  token = value;
  loginError = error;
  writeStore(TOKEN_KEY, value);
  listeners.forEach((l) => l());
}

export const useLichessConnected = () => useSyncExternalStore(subscribe, () => token !== null);
export const useLichessLoginError = () => useSyncExternalStore(subscribe, () => loginError);

// ---------------------------------------------------------------------------
// Logging in: OAuth 2 authorization code flow with PKCE.

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const randomText = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

/** Where Lichess sends the player back to: this site's own address, without the hash. */
const redirectUri = () => `${location.origin}/`;

interface PendingLogin {
  state: string;
  verifier: string;
  /** The page to return to. */
  hash: string;
  startedAt: number;
}

/** The address of Lichess's "allow Movetrace?" page. Remembers what the return needs. */
export async function startLichessLogin(): Promise<string> {
  const pending: PendingLogin = {
    state: randomText(),
    verifier: randomText(),
    hash: location.hash,
    startedAt: Date.now(),
  };
  // PKCE: Lichess gets only the hash of the verifier now. The verifier itself goes with the
  // code later, so a stolen code is useless to anyone else.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pending.verifier));
  writeStore(LOGIN_KEY, JSON.stringify(pending));
  const url = new URL('/oauth', LICHESS);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: base64Url(new Uint8Array(digest)),
    state: pending.state,
  }).toString();
  return url.href;
}

/**
 * Finishes a login when the address says we just came back from Lichess
 * ("/?code=...&state=..."). Cleans the address first, so a reload doesn't try the used code
 * again, and returns to the page the player left. Does nothing on a normal visit.
 */
export async function finishLichessLogin(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const state = params.get('state');
  const saved = readStore(LOGIN_KEY);
  if (!state || !saved) return;
  let pending: PendingLogin;
  try {
    pending = JSON.parse(saved) as PendingLogin;
  } catch {
    writeStore(LOGIN_KEY, null);
    return;
  }
  // A state we didn't make means the link didn't come from our own login.
  if (pending.state !== state) return;
  writeStore(LOGIN_KEY, null);
  history.replaceState(null, '', `${location.pathname}${pending.hash}`);
  const code = params.get('code');
  if (!code || Date.now() - pending.startedAt > LOGIN_MAX_AGE_MS) {
    setToken(
      token,
      params.get('error') === 'access_denied'
        ? 'You cancelled the Lichess login. Nothing was connected.'
        : 'The Lichess login did not finish. Please try again.',
    );
    return;
  }
  try {
    const res = await fetch(`${LICHESS}/api/token`, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: pending.verifier,
        redirect_uri: redirectUri(),
        client_id: CLIENT_ID,
      }),
    });
    const body = (await res.json()) as { access_token?: unknown };
    if (!res.ok || typeof body.access_token !== 'string') throw new Error(`status ${res.status}`);
    setToken(body.access_token);
  } catch (err) {
    reportError(err, 'Lichess login');
    setToken(null, 'Lichess did not accept the login. Please try again.');
  }
}

/** Forgets the token here and asks Lichess to cancel it too. */
export async function disconnectLichess(): Promise<void> {
  const old = token;
  setToken(null);
  cache.clear();
  if (!old) return;
  await fetch(`${LICHESS}/api/token`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${old}` },
  }).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Asking the explorer.

export class LichessError extends Error {}
/** Lichess won't answer this without a login. */
export class LichessLoginNeeded extends LichessError {}

/** Lichess asks for a full minute of silence after a 429. */
const PAUSE_MS = 60_000;
let pausedUntil = 0;
const CACHE_MAX = 500;
const cache = new Map<string, ReferencePosition>();
/** Lichess allows one request at a time, so each waits for the one before it. */
let queue: Promise<unknown> = Promise.resolve();

/** An answer we already have, so stepping back through moves is instant. */
export function cachedReference(q: ExplorerQuery): ReferencePosition | null {
  return cache.get(explorerUrl(q)) ?? null;
}

/** Statistics for a position. `signal` drops a question nobody waits for any more. */
export function fetchReference(q: ExplorerQuery, signal: AbortSignal): Promise<ReferencePosition> {
  const url = explorerUrl(q);
  const run = queue.then(async () => {
    signal.throwIfAborted();
    const known = cache.get(url);
    if (known) return known;
    if (!token && q.db === 'lichess') throw new LichessLoginNeeded('Connect Lichess first.');
    if (Date.now() < pausedUntil) {
      const seconds = Math.ceil((pausedUntil - Date.now()) / 1000);
      throw new LichessError(`Lichess asked us to slow down. Try again in ${seconds} seconds.`);
    }
    let res: Response;
    try {
      res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal,
      });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new LichessError('Lichess could not be reached. Check your connection.', {
        cause: err,
      });
    }
    if (res.status === 401) {
      if (token) setToken(null, 'Your Lichess login has ended. Please connect again.');
      throw new LichessLoginNeeded('Lichess wants a login for this.');
    }
    if (res.status === 429) {
      pausedUntil = Date.now() + PAUSE_MS;
      throw new LichessError('Lichess asked us to slow down. Try again in a minute.');
    }
    if (!res.ok) throw new LichessError(`Lichess answered with an error (${res.status}).`);
    const data = parseReference(await res.json());
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
    cache.set(url, data);
    return data;
  });
  queue = run.catch(() => undefined);
  return run;
}

/** For tests: start clean. */
export function resetLichess() {
  cache.clear();
  pausedUntil = 0;
  queue = Promise.resolve();
  setToken(null);
}
