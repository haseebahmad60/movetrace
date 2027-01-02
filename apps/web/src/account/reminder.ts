import { useEffect } from 'react';
import { scopeAccount, useScopeAccount } from '../data/scope';
import { DEMO_ACCOUNT } from '../games/demo-file';
import { pref, setPref, type PrefValue } from '../settings/prefs';
import { go } from '../ui/nav';
import { api } from './api';
import { getSyncStatus, useSyncStatus } from './sync';

/*
 * One reminder a day, also while Movetrace is closed (D-615, learn note 124). The server decides
 * when and sends it, and the service worker shows it (sw.ts). This file asks the browser for its
 * permission, and tells the server where to send to. It belongs to this browser, like the
 * choice of the hour: a phone can remind while the laptop stays quiet.
 */

export type ReminderHour = Exclude<PrefValue<'reminder'>, 'off'>;

/** Can this browser show a message of a closed page? On an iPhone only the installed app can. */
export const canRemind = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Turns it on, or changes the hour. Call it right in the click: only then a browser asks. */
export async function setReminder(hour: ReminderHour): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted')
    throw new Error(
      "Your browser doesn't let Movetrace show messages. Allow it in the browser's settings for this site, then try again.",
    );
  await tellServer(await newestWorker(), hour, pref('reminder') === 'off');
  setPref('reminder', hour);
}

export async function turnOffReminder(): Promise<void> {
  await forgetReminder();
  // Without a connection the server notices it with the next message, which nobody takes.
  await api('DELETE', '/reminder').catch(() => undefined);
}

/** Only in this browser. When a login ends, the server drops its part by itself. */
export async function forgetReminder(): Promise<void> {
  if (pref('reminder') === 'off') return;
  setPref('reminder', 'off');
  const worker = await navigator.serviceWorker?.getRegistration();
  await (await worker?.pushManager.getSubscription())?.unsubscribe();
}

/**
 * Tells the server again, because some of it may have changed since the last visit: the
 * browser's address, the time zone on a journey, or the account shown.
 */
export async function refreshReminder(): Promise<void> {
  const hour = pref('reminder');
  if (hour === 'off' || !getSyncStatus().signedIn || !canRemind()) return;
  // The player took the permission back in the settings of the browser.
  if (Notification.permission !== 'granted') return turnOffReminder();
  const worker = await navigator.serviceWorker.getRegistration();
  if (worker?.active) await tellServer(worker, hour);
}

/** Keeps the reminder right, and opens the puzzles when the player taps on it. Shows nothing. */
export function Reminder() {
  const { signedIn } = useSyncStatus();
  const account = useScopeAccount();
  useEffect(() => {
    // It didn't work, for example without a connection: the next start tries again.
    refreshReminder().catch(() => undefined);
  }, [signedIn, account]);
  useEffect(() => {
    const worker = navigator.serviceWorker;
    const onMessage = ({ data }: MessageEvent) => {
      if (data === 'puzzles') go('puzzles', { session: 'repeats' });
    };
    worker?.addEventListener('message', onMessage);
    return () => worker?.removeEventListener('message', onMessage);
  }, []);
  return null;
}

async function tellServer(worker: ServiceWorkerRegistration, hour: ReminderHour, first = false) {
  const { key } = await api<{ key: string }>('GET', '/reminder');
  const { endpoint, keys } = (await subscribe(worker, key)).toJSON();
  const account = scopeAccount();
  await api('PUT', '/reminder', {
    endpoint,
    ...keys,
    hour: Number(hour),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    // Null means all. The server doesn't know the sample games.
    account: account && account !== DEMO_ACCOUNT ? account : null,
    first,
  });
}

/** The browser gives the page an address, which takes only messages signed with this key. */
async function subscribe(worker: ServiceWorkerRegistration, key: string) {
  const options = { userVisibleOnly: true, applicationServerKey: key };
  const old = await worker.pushManager.getSubscription();
  try {
    return await worker.pushManager.subscribe(options);
  } catch (err) {
    if (!old)
      throw new Error(
        'Your browser could not turn on messages. In Brave, first turn on "Use Google services for push messaging" in its privacy settings.',
        { cause: err },
      );
    // The server has another key than before.
    await old.unsubscribe();
    return worker.pushManager.subscribe(options);
  }
}

/** The service worker of this version. Right after an update, an older one may still run. */
async function newestWorker(): Promise<ServiceWorkerRegistration> {
  const worker = await navigator.serviceWorker.getRegistration();
  if (!worker)
    throw new Error('Movetrace is not ready for this yet. Reload the page and try again.');
  await worker.update();
  const next = worker.installing ?? worker.waiting;
  if (next)
    await new Promise<void>((resolve) => {
      next.addEventListener('statechange', () => {
        if (next.state === 'activated' || next.state === 'redundant') resolve();
      });
    });
  return worker;
}
