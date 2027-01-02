import { existsSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The service worker in a small stand-in for the browser: caches, a site and two versions of
// it. What a real browser does with it is tested in e2e/offline.spec.ts.

const ORIGIN = 'https://site.test';
type Handler = (event: unknown) => void;
/** How a browser asks when the player reloads the page. */
const RELOAD: RequestInit = { cache: 'no-cache' };

/** What the site answers now. A path that is not here gives 404. */
let site: Record<string, string>;
let online: boolean;
let requested: string[];
let stores: Map<string, Map<string, Response>>;

const pathOf = (r: Request | string) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).pathname;

const siteFetch = async (r: Request | string): Promise<Response> => {
  if (!online) throw new TypeError('Failed to fetch');
  requested.push(pathOf(r));
  const body = site[pathOf(r)];
  return body === undefined ? new Response('', { status: 404 }) : new Response(body);
};

const cacheOf = (files: Map<string, Response>) => ({
  match: async (r: Request | string) => files.get(pathOf(r))?.clone(),
  put: async (r: Request | string, response: Response) => void files.set(pathOf(r), response),
  addAll: async (list: Request[]) => {
    const got = await Promise.all(list.map(async (r) => [pathOf(r), await siteFetch(r)] as const));
    if (got.some(([, r]) => !r.ok)) throw new TypeError('Request failed');
    for (const [path, r] of got) files.set(path, r);
  },
});

/** The windows that are open, and what the worker did with them. */
let windows: { postMessage: (m: string) => void; focus: () => void }[];
let shown: unknown[];
let did: string[];

/** Loads sw.ts as the build of one version, and returns ways to send it events. */
async function worker(version: string, files: string[]) {
  const handlers = new Map<string, Handler>();
  vi.stubGlobal('FILES', files);
  vi.stubGlobal('VERSION', version);
  vi.stubGlobal('self', {
    addEventListener: (type: string, fn: Handler) => handlers.set(type, fn),
    skipWaiting: async () => undefined,
    clients: {
      claim: async () => undefined,
      matchAll: async () => windows,
      openWindow: async (url: string) => did.push(`open ${url}`),
    },
    registration: { showNotification: async (...all: unknown[]) => shown.push(all) },
  });
  vi.resetModules();
  // A worker is a script, not a module, so TypeScript won't take a plain import.
  await vi.importActual('../src/sw');
  const wait = async (type: string, more: object = {}) => {
    let done: Promise<unknown> = Promise.resolve();
    // FILES and VERSION belong to this version, also when another one was loaded later.
    vi.stubGlobal('FILES', files);
    vi.stubGlobal('VERSION', version);
    handlers.get(type)!({ ...more, waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  };
  return {
    install: () => wait('install'),
    activate: () => wait('activate'),
    push: (message: object) => wait('push', { data: { json: () => message } }),
    tap: () => wait('notificationclick', { notification: { close: () => did.push('close') } }),
    /** The answer, or null when the worker leaves the request to the browser. */
    get: async (url: string, init?: RequestInit, mode?: string): Promise<string | null> => {
      let answer: Promise<Response> | null = null;
      const request = new Request(new URL(url, ORIGIN), init);
      // Only a browser can make a request of the mode "navigate".
      if (mode) Object.defineProperty(request, 'mode', { value: mode });
      handlers.get('fetch')!({ request, respondWith: (p: Promise<Response>) => (answer = p) });
      return answer && (await (answer as Promise<Response>)).text();
    },
  };
}

/** Puts a version on the site, in place of the one before, and loads its worker. */
async function deploy(n: number) {
  site = {
    '/': `page ${n} <script src="/assets/app-${n}.js"></script>`,
    [`/assets/app-${n}.js`]: `app ${n}`,
    '/engine/engine.wasm': `engine ${n}`,
  };
  return worker(`v${n}`, Object.keys(site));
}

async function deployAndStart(n: number) {
  const w = await deploy(n);
  await w.install();
  await w.activate();
  return w;
}

beforeEach(() => {
  site = {};
  online = true;
  requested = [];
  stores = new Map();
  windows = [];
  shown = [];
  did = [];
  let now = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => ++now);
  vi.stubGlobal('location', { origin: ORIGIN });
  vi.stubGlobal('fetch', siteFetch);
  vi.stubGlobal(
    'Request',
    class extends Request {
      constructor(url: string | URL, init?: RequestInit) {
        super(new URL(url, ORIGIN), init);
      }
    },
  );
  vi.stubGlobal('caches', {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      return cacheOf(stores.get(name)!);
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  });
  return () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  };
});

describe('service worker (D-280)', () => {
  it('without internet: the page, its files and the engine come from the saved set', async () => {
    const w = await deployAndStart(1);
    online = false;
    expect(await w.get('/')).toContain('page 1');
    expect(await w.get('/?lichess=done')).toContain('page 1');
    expect(await w.get('/assets/app-1.js')).toBe('app 1');
    expect(await w.get('/engine/engine.wasm')).toBe('engine 1');
    await expect(w.get('/robots.txt')).rejects.toThrow('Failed to fetch');
  });

  it('starts from the saved set without asking the site (D-622)', async () => {
    const w = await deployAndStart(1);
    await deploy(2);
    requested = [];
    expect(await w.get('/', undefined, 'navigate')).toContain('page 1');
    expect(await w.get('/?shared-text=secret', undefined, 'navigate')).toContain('page 1');
    // Another page of the site is not the app.
    site['/privacy'] = 'privacy';
    expect(await w.get('/privacy', undefined, 'navigate')).toBe('privacy');
    expect(requested).toEqual(['/privacy']);
    // The browser found the new version meanwhile. The next start has it.
    const second = await deployAndStart(2);
    requested = [];
    expect(await second.get('/', undefined, 'navigate')).toContain('page 2');
    expect(requested).toEqual([]);
  });

  it('a start before anything is saved asks the site', async () => {
    const w = await deploy(1);
    expect(await w.get('/', undefined, 'navigate')).toContain('page 1');
    expect(requested).toEqual(['/']);
  });

  it('a reload at a site that never answers: the saved page after 3 seconds (D-324)', async () => {
    const w = await deployAndStart(1);
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const open = (url: string) => {
      let text: string | null = null;
      void w.get(url, RELOAD, 'navigate').then((t) => (text = t));
      return () => text;
    };
    const page = open('/');
    const unknown = open('/privacy.html');
    await vi.advanceTimersByTimeAsync(2_900);
    expect(page()).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    vi.useRealTimers();
    await vi.waitFor(() => expect(page()).toContain('page 1'));
    expect(unknown()).toBeNull();
  });

  it('a reload asks the site, so a new version shows at once', async () => {
    const w = await deployAndStart(1);
    await deploy(2);
    expect(await w.get('/', RELOAD, 'navigate')).toContain('page 2');
    expect(await w.get('/assets/app-2.js')).toBe('app 2');
  });

  it('asks the site for the page without what a phone shared (D-613)', async () => {
    const w = await deployAndStart(1);
    const asked: string[] = [];
    vi.stubGlobal('fetch', (r: Request | string) => {
      asked.push(typeof r === 'string' ? r : r.url);
      return siteFetch(r);
    });
    expect(await w.get('/?shared-text=secret', RELOAD, 'navigate')).toContain('page 1');
    expect(asked).toEqual(['/']);
  });

  it('a connection without internet: the engine comes from the saved set at once (D-651)', async () => {
    const w = await deployAndStart(1);
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    expect(await w.get('/engine/engine.wasm')).toBe('engine 1');
    expect(await w.get('/assets/app-1.js')).toBe('app 1');
  });

  it('looks for the saved sets once, not for every file', async () => {
    const w = await deployAndStart(1);
    const keys = vi.spyOn(caches, 'keys');
    for (let i = 0; i < 5; i++) await w.get('/assets/app-1.js');
    expect(keys.mock.calls.length).toBeLessThan(2);
  });

  it('keeps the Lichess puzzles it got, through updates too (D-656)', async () => {
    const w = await deployAndStart(1);
    site['/lichess-puzzles/fork-1400.csv'] = 'forks';
    expect(await w.get('/lichess-puzzles/fork-1400.csv')).toBe('forks');
    await deployAndStart(2);
    const third = await deployAndStart(3);
    online = false;
    expect(await third.get('/lichess-puzzles/fork-1400.csv')).toBe('forks');
    await expect(third.get('/lichess-puzzles/pin-1400.csv')).rejects.toThrow('Failed to fetch');
  });

  it('hashed files come from the saved set without asking the site', async () => {
    const w = await deployAndStart(1);
    requested = [];
    await w.get('/assets/app-1.js');
    expect(requested).toEqual([]);
  });

  it('a tab from before the update still gets its files, two updates later no more', async () => {
    await deployAndStart(1);
    const second = await deployAndStart(2);
    expect(await second.get('/assets/app-1.js')).toBe('app 1');
    online = false;
    expect(await second.get('/')).toContain('page 2');
    online = true;
    await deployAndStart(3);
    expect([...stores.keys()]).toEqual(['movetrace-v2', 'movetrace-v3']);
  });

  it('an install with a missing file changes nothing', async () => {
    const w = await deployAndStart(1);
    const second = await deploy(2);
    delete site['/engine/engine.wasm'];
    await expect(second.install()).rejects.toThrow('Request failed');
    online = false;
    expect(await w.get('/')).toContain('page 1');
  });

  it('does not save the page of one version with the files of another (D-202)', async () => {
    const w = await deployAndStart(1);
    const second = await deploy(2);
    site['/'] = 'page 1 <script src="/assets/app-1.js"></script>';
    await expect(second.install()).rejects.toThrow('another version');
    expect([...stores.keys()]).toEqual(['movetrace-v1']);
    online = false;
    expect(await w.get('/')).toContain('page 1');
  });

  it('leaves the account, other sites and writes alone', async () => {
    const w = await deployAndStart(1);
    expect(await w.get('/api/auth/me')).toBeNull();
    expect(await w.get('https://api.chess.com/pub/player/x')).toBeNull();
    expect(await w.get('/', { method: 'POST' })).toBeNull();
    expect(await w.get('/sw.js')).toBeNull();
  });
});

describe('the daily reminder (D-615)', () => {
  it('shows the words of the server, with icons that are here without internet too', async () => {
    const w = await deployAndStart(1);
    await w.push({ title: '2 puzzles are due for review', body: 'From your games.' });
    expect(shown).toEqual([
      [
        '2 puzzles are due for review',
        expect.objectContaining({ body: 'From your games.', tag: 'reminder' }),
      ],
    ]);
    const [, options] = shown[0] as [string, { icon: string; badge: string }];
    for (const picture of [options.icon, options.badge])
      expect(existsSync(new URL(`../public${picture}`, import.meta.url))).toBe(true);
  });

  it('opens the puzzles: in the window that is open, else in a new one', async () => {
    const w = await deployAndStart(1);
    await w.tap();
    expect(did).toEqual(['close', 'open /#/puzzles?session=repeats']);
    did = [];
    const page = (name: string) => ({
      postMessage: (m: string) => did.push(`${name} ${m}`),
      focus: () => did.push(`${name} focus`),
    });
    windows = [page('last used'), page('older')];
    await w.tap();
    expect(did).toEqual(['close', 'last used puzzles', 'last used focus']);
  });
});
