import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExplorerQuery } from '@movetrace/core';

/*
 * The Lichess login and explorer client (D-101), against a fake Lichess. The module reads
 * localStorage when it loads, so the browser globals are set up first and it is imported
 * fresh for each test.
 */

const store = new Map<string, string>();
const localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const TOKEN = 'movetrace:lichess-token';
const LOGIN = 'movetrace:lichess-login';

let fetchMock: ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;
let replaced: string | null;
const page = { origin: 'https://site.example', pathname: '/', search: '', hash: '' };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const load = () => import('../src/openings/lichess');
const query = (play: string[] = []): ExplorerQuery => ({ db: 'masters', play });
const never = new AbortController().signal;

beforeEach(() => {
  vi.resetModules();
  store.clear();
  replaced = null;
  Object.assign(page, { search: '', hash: '' });
  fetchMock = vi.fn(async () => json({ moves: [], white: 1, draws: 0, black: 0 }));
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('location', page);
  vi.stubGlobal('history', {
    replaceState: (_: unknown, __: string, url: string) => (replaced = url),
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('login', () => {
  /** Starts a login and "comes back" from Lichess with these parameters. */
  async function comeBack(params: (state: string) => Record<string, string>) {
    page.hash = '#/openings?view=explorer';
    const lichess = await load();
    const url = new URL(await lichess.startLichessLogin());
    page.search = `?${new URLSearchParams(params(url.searchParams.get('state')!))}`;
    page.hash = '';
    return { lichess, url };
  }

  it('sends the hash of the verifier, asks for no scope, and finishes on the same page', async () => {
    fetchMock.mockResolvedValue(json({ access_token: 'lio_abc' }));
    const { lichess, url } = await comeBack((state) => ({ code: 'c1', state }));
    expect(url.origin + url.pathname).toBe('https://lichess.org/oauth');
    expect(url.searchParams.has('scope')).toBe(false);
    const { verifier } = JSON.parse(store.get(LOGIN)!) as { verifier: string };
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    expect(url.searchParams.get('code_challenge')).toBe(Buffer.from(digest).toString('base64url'));
    expect(url.href).not.toContain(verifier);

    await lichess.finishLichessLogin();
    expect(replaced).toBe('/#/openings?view=explorer');
    const [to, init] = fetchMock.mock.calls[0]!;
    expect(to).toBe('https://lichess.org/api/token');
    expect(Object.fromEntries(init!.body as URLSearchParams)).toMatchObject({
      code: 'c1',
      code_verifier: verifier,
      redirect_uri: 'https://site.example/',
    });
    expect(store.get(TOKEN)).toBe('lio_abc');
    expect(store.has(LOGIN)).toBe(false);
  });

  it('ignores a return it did not start (wrong state)', async () => {
    const { lichess } = await comeBack(() => ({ code: 'c1', state: 'forged' }));
    await lichess.finishLichessLogin();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.has(TOKEN)).toBe(false);
  });

  it('stores nothing when the player cancels or Lichess refuses', async () => {
    const cancelled = await comeBack((state) => ({ error: 'access_denied', state }));
    await cancelled.lichess.finishLichessLogin();
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(json({ error: 'invalid_grant' }, 400));
    const refused = await comeBack((state) => ({ code: 'c1', state }));
    await refused.lichess.finishLichessLogin();
    expect(store.has(TOKEN)).toBe(false);
  });
});

describe('explorer requests', () => {
  beforeEach(() => void store.set(TOKEN, 'lio_abc'));

  it('sends the token, and asks the same question only once', async () => {
    const lichess = await load();
    await lichess.fetchReference(query(), never);
    await lichess.fetchReference(query(), never);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![1]!.headers).toEqual({ Authorization: 'Bearer lio_abc' });
    expect(lichess.cachedReference(query())).toMatchObject({ games: 1 });
  });

  it('asks one question at a time and skips dropped ones', async () => {
    const lichess = await load();
    let answer!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const first = lichess.fetchReference(query(['e2e4']), never);
    const stop = new AbortController();
    const dropped = lichess.fetchReference(query(['d2d4']), stop.signal);
    const last = lichess.fetchReference(query(['c2c4']), never);
    await new Promise((r) => setTimeout(r));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    stop.abort();
    answer(json({ moves: [] }));
    await first;
    await expect(dropped).rejects.toThrow();
    await last;
    expect(fetchMock.mock.calls.map(([u]) => /play=(\w+)/.exec(u)![1])).toEqual(['e2e4', 'c2c4']);
  });

  it('is silent for a minute after "too many requests"', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const lichess = await load();
    fetchMock.mockResolvedValueOnce(new Response('', { status: 429 }));
    await expect(lichess.fetchReference(query(), never)).rejects.toThrow(/slow down/);
    await expect(lichess.fetchReference(query(), never)).rejects.toThrow(/60 seconds/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 61_000);
    await lichess.fetchReference(query(), never);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks for masters without a login, but never for players', async () => {
    store.clear();
    const lichess = await load();
    await lichess.fetchReference(query(), never);
    expect(fetchMock.mock.calls[0]![1]!.headers).toEqual({});
    const players = lichess.fetchReference({ db: 'lichess', play: [] }, never);
    await expect(players).rejects.toBeInstanceOf(lichess.LichessLoginNeeded);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(new Response('', { status: 401 }));
    await expect(lichess.fetchReference(query(['e2e4']), never)).rejects.toBeInstanceOf(
      lichess.LichessLoginNeeded,
    );
  });

  it('drops an ended login, and disconnecting cancels the token at Lichess', async () => {
    let lichess = await load();
    fetchMock.mockResolvedValueOnce(new Response('', { status: 401 }));
    await expect(lichess.fetchReference(query(), never)).rejects.toThrow(/login/);
    expect(store.has(TOKEN)).toBe(false);

    vi.resetModules();
    store.set(TOKEN, 'lio_abc');
    lichess = await load();
    await lichess.disconnectLichess();
    expect(store.has(TOKEN)).toBe(false);
    expect(fetchMock).toHaveBeenLastCalledWith('https://lichess.org/api/token', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer lio_abc' },
    });
  });
});
