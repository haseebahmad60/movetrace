import { beforeEach, describe, expect, it, vi } from 'vitest';

// The service worker in a small stand-in for the browser: caches, a site and two versions of
// it. What a real browser does with it is tested in e2e/offline.spec.ts.

const ORIGIN = 'https://site.test';
type Handler = (event: unknown) => void;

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
  put: async (r: string, response: Response) => void files.set(pathOf(r), response),
  addAll: async (list: Request[]) => {
    const got = await Promise.all(list.map(async (r) => [pathOf(r), await siteFetch(r)] as const));
    if (got.some(([, r]) => !r.ok)) throw new TypeError('Request failed');
    for (const [path, r] of got) files.set(path, r);
  },
});

/** Loads sw.ts as the build of one version, and returns ways to send it events. */
async function worker(version: string, files: string[]) {
  const handlers = new Map<string, Handler>();
  vi.stubGlobal('FILES', files);
  vi.stubGlobal('VERSION', version);
  vi.stubGlobal('self', {
    addEventListener: (type: string, fn: Handler) => handlers.set(type, fn),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
  });
  vi.resetModules();
  // A worker is a script, not a module, so TypeScript won't take a plain import.
  await vi.importActual('../src/sw');
  const wait = async (type: string) => {
    let done: Promise<unknown> = Promise.resolve();
    // FILES and VERSION belong to this version, also when another one was loaded later.
    vi.stubGlobal('FILES', files);
    vi.stubGlobal('VERSION', version);
    handlers.get(type)!({ waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  };
  return {
    install: () => wait('install'),
    activate: () => wait('activate'),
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

  it('a site that never answers: the page comes from the saved set after 5 seconds (D-324)', async () => {
    const w = await deployAndStart(1);
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const open = (url: string) => {
      let text: string | null = null;
      void w.get(url, undefined, 'navigate').then((t) => (text = t));
      return () => text;
    };
    const page = open('/');
    const unknown = open('/privacy.html');
    await vi.advanceTimersByTimeAsync(4_900);
    expect(page()).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    vi.useRealTimers();
    await vi.waitFor(() => expect(page()).toContain('page 1'));
    expect(unknown()).toBeNull();
  });

  it('with internet the page always comes from the site, so a new version shows at once', async () => {
    const w = await deployAndStart(1);
    await deploy(2);
    expect(await w.get('/')).toContain('page 2');
    expect(await w.get('/assets/app-2.js')).toBe('app 2');
  });

  it('asks the site for the page without what a phone shared (D-613)', async () => {
    const w = await deployAndStart(1);
    const asked: string[] = [];
    vi.stubGlobal('fetch', (r: Request | string) => {
      asked.push(typeof r === 'string' ? r : r.url);
      return siteFetch(r);
    });
    expect(await w.get('/?shared-text=secret', undefined, 'navigate')).toContain('page 1');
    expect(asked).toEqual(['/']);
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
