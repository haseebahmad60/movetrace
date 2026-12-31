import { useSyncExternalStore } from 'react';

/*
 * The app starts from its own copy (D-622). Meanwhile the browser fetches a newer version, if
 * there is one, and its service worker takes over when every file is here. An installed app can
 * also stay open for days, and has no reload button on a phone. So when the player comes back
 * to it, it asks the site at most once an hour (D-602). In both cases the header offers the new
 * version. The player decides when, so no puzzle is cut off.
 */

const CHECK_EVERY_MS = 60 * 60_000;
/** A new version that could not be kept, for example on a full disk, is offered after this. */
const FIRST_CHECK_MS = 60_000;

let found = false;
const listeners = new Set<() => void>();

/**
 * /sw.js starts with the list of all files of the newest version (vite.config.ts). A page whose
 * own files are not in it is from an older one. Null when the answer is something else, such as
 * a login page of a hotel's Wi-Fi.
 */
export function isOld(worker: string, mine: string[]): boolean | null {
  if (!worker.startsWith('const FILES = [')) return null;
  return mine.some((file) => !worker.includes(JSON.stringify(file)));
}

/** The files this page was started with. */
const myFiles = () =>
  [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')]
    .map((s) => new URL(s.src).pathname)
    .filter((path) => path.startsWith('/assets/'));

async function check() {
  if (found) return;
  try {
    // The service worker never answers this address itself, so it is always the site's.
    const response = await fetch('/sw.js', { cache: 'no-store' });
    if (!response.ok || !isOld(await response.text(), myFiles())) return;
    found = true;
    listeners.forEach((l) => l());
  } catch {
    // No connection: the next visit asks again.
  }
}

export function watchForNewVersion() {
  if (!import.meta.env.PROD) return;
  // The first worker of all takes over too. It belongs to this page, so nothing is offered.
  navigator.serviceWorker?.addEventListener('controllerchange', () => void check());
  window.setTimeout(() => void check(), FIRST_CHECK_MS);
  let last = Date.now();
  const back = () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < CHECK_EVERY_MS) return;
    last = Date.now();
    void check();
  };
  document.addEventListener('visibilitychange', back);
  // On a computer the window often stays in view while the player works in another one.
  window.addEventListener('focus', back);
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export const useNewVersion = () => useSyncExternalStore(subscribe, () => found);
