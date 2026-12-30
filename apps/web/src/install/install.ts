import { useSyncExternalStore } from 'react';
import { keepStorage } from '../data/storage';

/*
 * Movetrace as an app with its own icon and window (D-600, learn note 120). The browser does the
 * installing. Chrome and Edge let the page open their install window; in the others the player
 * finds it in a menu, so the page says where.
 */

/** Chrome and Edge send this when the page can be installed and is not yet. */
interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallState =
  /** This window is the app. */
  | 'app'
  /** Installed just now, from this tab. */
  | 'installed'
  /** `install` opens the browser's install window. */
  | 'ready'
  /** The player does it in the browser's own menu. */
  | 'by-hand';

let prompt: InstallPrompt | null = null;
let installed = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

/** Does this window run as an app? iPhones older than iOS 11.3 only know `standalone`. */
export const isApp = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true;

/** Has to run before the page is drawn: the browser sends its event once, and early. */
export function watchInstall() {
  window.addEventListener('beforeinstallprompt', (event) => {
    // On a phone Chrome would put its own bar over the menu at the bottom.
    event.preventDefault();
    prompt = event as InstallPrompt;
    tell();
  });
  window.addEventListener('appinstalled', () => {
    prompt = null;
    installed = true;
    tell();
    // Browsers say yes to an installed site, so the games are not deleted on a full disk.
    void keepStorage();
  });
}

/** Opens the browser's install window. Each prompt works once; Chrome sends a new one later. */
export async function install(): Promise<void> {
  const mine = prompt;
  prompt = null;
  try {
    await mine?.prompt();
  } finally {
    tell();
  }
}

const state = (): InstallState =>
  isApp() ? 'app' : installed ? 'installed' : prompt ? 'ready' : 'by-hand';

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export const useInstall = (): InstallState => useSyncExternalStore(subscribe, state);
