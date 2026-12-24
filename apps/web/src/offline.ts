import { reportError } from './errors';

/**
 * Starts the service worker (sw.ts), which keeps the app's files so it opens without internet
 * (D-280). It waits until the page is loaded, so its downloads don't slow down the first screen.
 */
export function keepForOffline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const start = () =>
    navigator.serviceWorker.register('/sw.js').catch((err: unknown) => {
      // No connection, or a browser that blocks it (private windows): the app works without.
      if (navigator.onLine && !(err instanceof DOMException)) reportError(err, 'Service worker');
    });
  if (document.readyState === 'complete') void start();
  else window.addEventListener('load', () => void start(), { once: true });
}
