/*
 * The service worker: Movetrace opens without internet (D-280, learn note 61). The build turns
 * this file into /sw.js and fills in FILES and VERSION (see vite.config.ts).
 *
 * With a connection, the page itself always comes from the site, so nobody is stuck on an old
 * version. Everything a version needs is kept as one set: a new set replaces nothing until all
 * of its files are here.
 */

/** Every file of this version. */
declare const FILES: string[];
/** Changes with every build that changes any file. */
declare const VERSION: string;

const worker = self as unknown as ServiceWorkerGlobalScope;
const PREFIX = 'movetrace-';
const CACHE = PREFIX + VERSION;
/** The version before stays too: a tab opened before an update still needs its files (D-195). */
const KEEP = 2;
/** When each set was complete. In the cache itself, because names are not in order of age. */
const STAMP = '/sw-saved-at';

worker.addEventListener('install', (event) => {
  // addAll saves all files or none. If one is missing, for example in the middle of a deploy,
  // this install fails and the browser tries again on a later visit.
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(FILES.map((url) => new Request(url, { cache: 'no-cache' })));
      // A deploy can also give the page of one version with the files of another (D-202).
      const page = await (await cache.match('/'))!.text();
      const needs = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]!);
      if (!needs.length || needs.some((url) => !FILES.includes(url))) {
        await caches.delete(CACHE);
        throw new Error('The page belongs to another version');
      }
      await cache.put(STAMP, new Response(String(Date.now())));
      await worker.skipWaiting();
    })(),
  );
});

worker.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const sets = await completeSets();
      const keep = sets.slice(0, KEEP);
      const names = (await caches.keys()).filter((n) => n.startsWith(PREFIX));
      await Promise.all(names.filter((n) => !keep.includes(n)).map((n) => caches.delete(n)));
      await worker.clients.claim();
    })(),
  );
});

worker.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // The account and other sites are never kept here.
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;
  // Files in /assets have a hash of their content in the name, so a kept one is never old.
  event.respondWith(
    url.pathname.startsWith('/assets/')
      ? kept(request).then((hit) => hit ?? fetch(request))
      : fromSite(request),
  );
});

/** A connection that is there but doesn't answer: after this long, open the kept page. */
const SLOW_MS = 5_000;

/**
 * The site's answer, or the kept file when there is none. A bad connection often gives no
 * error, only silence. Then a page that opens the app gets the kept one after 5 seconds
 * (D-324). It belongs to a complete set, so its files are here too.
 */
async function fromSite(request: Request): Promise<Response> {
  // What a phone shared stands behind the address (D-613). It is for the page, not for the site.
  const { pathname, search } = new URL(request.url);
  const home = request.mode === 'navigate' && pathname === '/' && search;
  const answer = fetch(home ? '/' : request);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<undefined>((resolve) => {
    if (request.mode === 'navigate') timer = setTimeout(() => resolve(undefined), SLOW_MS);
  });
  try {
    const first = await Promise.race([answer, slow]);
    return first ?? (await kept(request)) ?? (await answer);
  } catch (err) {
    const hit = await kept(request);
    if (hit) return hit;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** The names of the complete sets, newest first. */
async function completeSets(): Promise<string[]> {
  const found: { name: string; at: number }[] = [];
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX)) continue;
    const stamp = await (await caches.open(name)).match(STAMP);
    if (stamp) found.push({ name, at: Number(await stamp.text()) });
  }
  return found.sort((a, b) => b.at - a.at).map((s) => s.name);
}

/**
 * A file from the newest set that has it. "?x=1" behind the address makes no difference, and
 * neither does the server's Vary header: a script tag sends other headers than our download did.
 */
async function kept(request: Request): Promise<Response | undefined> {
  for (const name of await completeSets()) {
    const hit = await (
      await caches.open(name)
    ).match(request, { ignoreSearch: true, ignoreVary: true });
    if (hit) return hit;
  }
  return undefined;
}
