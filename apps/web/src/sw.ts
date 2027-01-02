/*
 * The service worker: Movetrace opens without internet (D-280, learn note 61), and shows the
 * daily reminder while it is closed (D-615, learn note 124). The build turns this file into
 * /sw.js and fills in FILES and VERSION (see vite.config.ts).
 *
 * Everything a version needs is kept as one set: a new set replaces nothing until all of its
 * files are here. The app starts from the newest set, so it doesn't wait for a connection
 * (D-622), and every file of it comes from there, the engine too (D-651). At every start the
 * browser looks for a newer /sw.js by itself, and the page offers the new version when its set
 * is here (install/new-version.ts). A reload asks the site first, so nobody is stuck on an old
 * version.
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
/** The Lichess puzzles that this device got. They are not part of a version (D-656). */
const LICHESS = 'lichess-puzzles-1';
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
      sets = undefined;
      await worker.skipWaiting();
    })(),
  );
});

worker.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      sets = undefined;
      const keep = (await completeSets()).slice(0, KEEP).map((s) => s.name);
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
  if (url.pathname.startsWith('/lichess-puzzles/')) return event.respondWith(lichess(request));
  // Files in /assets have a hash of their content in the name, so a kept one is never old. The
  // others belong to the set. Asking the site for them froze the puzzles on a phone that had a
  // connection without internet: the engine was here, and the page waited for it (D-651).
  const file = url.pathname.startsWith('/assets/') || FILES.includes(url.pathname);
  const fresh = request.mode === 'navigate' && (url.pathname !== '/' || isReload(request));
  event.respondWith(
    file && !fresh ? kept(request).then((hit) => hit ?? fromSite(request)) : fromSite(request),
  );
});

/** A file of Lichess puzzles: kept the first time, because it never changes. */
async function lichess(request: Request): Promise<Response> {
  const cache = await caches.open(LICHESS);
  const hit = await cache.match(request, { ignoreVary: true });
  if (hit) return hit;
  const answer = await fetch(request);
  // A full disk must not take the puzzles away from a player who is online.
  if (answer.ok) await cache.put(request, answer.clone()).catch(() => undefined);
  return answer;
}

/** The browser wants the page fresh from the site then. */
const isReload = ({ cache }: Request) => cache === 'no-cache' || cache === 'reload';

/** The daily reminder. The browser starts this worker for it, also when no page is open. */
worker.addEventListener('push', (event) => {
  // The words come from the server, so also a worker of an older version shows the right ones.
  const { title, body } = event.data!.json() as { title: string; body: string };
  const options = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    // The one from yesterday goes, if it is still there, and the phone tells of the new one.
    tag: 'reminder',
    renotify: true,
  };
  event.waitUntil(worker.registration.showNotification(title, options));
});

/** To the repeats, which the message is about: in the window that was used last, or in a new one. */
worker.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const [open] = await worker.clients.matchAll({ type: 'window' });
      if (!open) return worker.clients.openWindow('/#/puzzles?session=repeats');
      // The page goes there itself (account/reminder.ts). It knows if it is there already.
      open.postMessage('puzzles');
      return open.focus();
    })(),
  );
});

/** A connection that is there but doesn't answer: after this long, a reload gets the kept page. */
const SLOW_MS = 3_000;

/**
 * The site's answer, or the kept file when there is none. A bad connection often gives no
 * error, only silence. Then a page gets the kept one after 3 seconds (D-324). It belongs to a
 * complete set, so its files are here too.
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

interface FileSet {
  name: string;
  files: Cache;
  at: number;
}
/** Kept while this worker runs: looking for the sets again for every file costs a phone time. */
let sets: Promise<FileSet[]> | undefined;

/** The complete sets, newest first. */
function completeSets(): Promise<FileSet[]> {
  sets ??= findSets().then((found) => {
    // Nothing is saved yet: look again next time.
    if (!found.length) sets = undefined;
    return found;
  });
  sets.catch(() => (sets = undefined));
  return sets;
}

async function findSets(): Promise<FileSet[]> {
  const found: FileSet[] = [];
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX)) continue;
    const files = await caches.open(name);
    const stamp = await files.match(STAMP);
    if (stamp) found.push({ name, files, at: Number(await stamp.text()) });
  }
  return found.sort((a, b) => b.at - a.at);
}

/**
 * A file from the newest set that has it. "?x=1" behind the address makes no difference, and
 * neither does the server's Vary header: a script tag sends other headers than our download did.
 */
async function kept(request: Request): Promise<Response | undefined> {
  for (const { files } of await completeSets()) {
    const hit = await files.match(request, { ignoreSearch: true, ignoreVary: true });
    if (hit) return hit;
  }
  return undefined;
}
