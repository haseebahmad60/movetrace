import { loadingAhead } from './components/loadable';
import { deepScanRunning } from './engine/deep';
import { analysisRunning } from './engine/run';
import { reportAfterReload } from './errors';
import { importRunning } from './import-run';

/*
 * A new version of the site has new file names, and the old files go away. A tab that was
 * open before the update then can't load a page it hasn't visited yet (D-195). Reloading
 * fetches the new version, so do that once, by itself.
 */

const KEY = 'movetrace:reloaded-at';
/** Loading failed again this soon after our own reload: it is something else, so stop. */
export const RELOAD_GAP_MS = 60_000;

export interface ReloadCheck {
  now: number;
  /** When this tab last reloaded itself, or null. */
  last: number | null;
  online: boolean;
  /** An analysis, a deep scan or an import runs. A reload would stop it, so the player decides. */
  busy: boolean;
}

export function shouldReload({ now, last, online, busy }: ReloadCheck): boolean {
  return online && !busy && (last === null || now - last > RELOAD_GAP_MS);
}

/** Vite sends "vite:preloadError" when a part of the app can't be loaded. */
export function watchForUpdates() {
  window.addEventListener('vite:preloadError', (event) => {
    // Nobody asked for that page yet.
    if (loadingAhead()) return;
    try {
      const saved = sessionStorage.getItem(KEY);
      const check = {
        now: Date.now(),
        last: saved === null ? null : Number(saved),
        online: navigator.onLine,
        busy: analysisRunning() || deepScanRunning() || importRunning(),
      };
      if (!shouldReload(check)) return;
      sessionStorage.setItem(KEY, String(check.now));
    } catch {
      // Without sessionStorage there is no guard against a reload loop: show the error.
      return;
    }
    reportAfterReload(event.payload);
    window.location.reload();
  });
}

/** The messages Chrome, Firefox and Safari give when a page's code can't be loaded. */
export function isLoadError(error: Error): boolean {
  return /dynamically imported module|importing a module script/i.test(error.message);
}
