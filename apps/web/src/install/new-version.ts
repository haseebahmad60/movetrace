import { useSyncExternalStore } from 'react';

/*
 * An installed app can stay open for days, and has no reload button on a phone. So when the
 * player comes back to it, it asks the site at most once an hour whether there is a new version
 * (D-602). The header then offers it. The player decides when, so no puzzle is cut off.
 */

export const CHECK_EVERY_MS = 60 * 60_000;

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
  let last = Date.now();
  const back = () => {
    if (found || document.visibilityState !== 'visible' || Date.now() - last < CHECK_EVERY_MS)
      return;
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
