import { useSyncExternalStore } from 'react';
import { api, currentUser, type User } from './api';
import { db } from '../data/db';
import { forgetReminder } from './reminder';
import {
  accountDeleted,
  keepOut,
  loggedInAs,
  queueEverything,
  setSignedIn,
  syncNow,
  type SyncResult,
} from './sync';

/*
 * Who is logged in, for the account part of Settings (D-340, learn note 75). Only the server
 * knows for sure, and it can't always be reached. So "unreachable" is a state of its own: a
 * player without internet is not logged out, and must not see a login form.
 */
export type Login =
  | { state: 'checking' | 'unreachable' }
  /** `ended`: nobody logged out here, but the server no longer knows this login. */
  | { state: 'out'; ended: boolean }
  | { state: 'in'; user: User };

export interface LoginStatus {
  login: Login;
  /** What just happened to the login, for the player. */
  news: string | null;
}

let status: LoginStatus = { login: { state: 'checking' }, news: null };
const listeners = new Set<() => void>();

function set(patch: Partial<LoginStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l());
}

export const getLoginStatus = () => status;

export function useLogin(): LoginStatus {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, getLoginStatus);
}

/** Forgets the news, so an old message doesn't greet the next visit. */
export const clearLoginNews = () => set({ news: null });

/** Asks the server who is logged in, and keeps sync in step with the answer. */
export async function checkLogin(): Promise<void> {
  try {
    const user = await currentUser();
    if (user) {
      await loggedInAs(user);
      set({ login: { state: 'in', user } });
      return;
    }
    // A session ends after some weeks, or from another device.
    const { login } = status;
    const ended =
      login.state === 'in' ||
      (login.state === 'out' && login.ended) ||
      (await db.settings.get('syncSignedIn'))?.value === true;
    set({ login: { state: 'out', ended } });
    await setSignedIn(false);
  } catch {
    set({ login: { state: 'unreachable' } });
  }
}

/** What a sync changed, in the player's words. Empty when nothing was new. */
export function syncedText({ restored, games, progress }: SyncResult): string {
  const parts: string[] = [];
  if (restored.mistakes) parts.push(`Got ${count(restored.mistakes, 'puzzle')} from your account.`);
  else if (restored.attempts || restored.reviews || restored.results)
    parts.push('Got your newest progress from your account.');
  if (games) parts.push(`Saved ${count(games, 'game')} to your account.`);
  else if (progress) parts.push('Saved your progress to your account.');
  return parts.join(' ');
}

const count = (n: number, one: string) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;

/** After a login: brings this browser and the account in step. */
async function arrive(how: string): Promise<void> {
  await checkLogin();
  // A sync that failed is explained by the sync status, and tried again by itself.
  const synced = await syncNow().catch(() => null);
  set({ news: synced ? `${how} ${syncedText(synced)}`.trim() : how });
}

export async function logIn(kind: 'login' | 'signup', email: string, password: string) {
  await api('POST', `/auth/${kind}`, { email, password });
  await arrive(kind === 'signup' ? 'Account created.' : 'Logged in.');
}

/** The server logged the player in through Google and sent them back to Settings. */
export const cameFromGoogle = (passwordRemoved = false) =>
  arrive(
    passwordRemoved
      ? 'Logged in with Google. The old password of this account was removed and its other logins were ended, because nobody had checked who chose it. You can set a new one below.'
      : 'Logged in with Google.',
  );

/** "Yes, the games and puzzles of the earlier login belong in this account too" (D-344). */
export async function addOtherData(): Promise<void> {
  await queueEverything();
  const synced = await syncNow().catch(() => null);
  set({
    news: synced
      ? `Added. ${syncedText(synced)}`.trim()
      : 'They go to this account as soon as the server answers.',
  });
}

export async function leaveOtherData(): Promise<void> {
  await keepOut();
  set({
    news: 'Left out. A puzzle you practice from now on still goes to this account, with its game.',
  });
}

export async function logOut(): Promise<void> {
  // What still waits would stay behind until the next login. If it can't go now, it waits.
  if (await db.syncQueue.count()) await syncNow().catch(() => undefined);
  await api('POST', '/auth/logout');
  set({ login: { state: 'out', ended: false } });
  await setSignedIn(false);
  await forgetReminder();
  set({
    news: 'Logged out. Your games and puzzles are still in this browser. "Clear this browser" below takes them out too.',
  });
}

export async function logOutOthers(): Promise<void> {
  await api('POST', '/auth/logout-others');
  await checkLogin();
}

/** `current` is empty for an account that only used Google until now. */
export async function changePassword(current: string, next: string): Promise<void> {
  await api('POST', '/auth/password', { current: current || undefined, next });
  await checkLogin();
}

/** The password proves it is the owner (D-543). An account with only Google has none. */
export async function deleteAccount(password?: string): Promise<void> {
  await api('DELETE', '/account', { password });
  set({ login: { state: 'out', ended: false } });
  await accountDeleted();
  await forgetReminder();
  set({
    news: 'Your account is deleted. Your games and puzzles are still in this browser, and a new account would get them.',
  });
}

/** For tests: forget the in-memory state between cases. */
export function resetLoginForTests() {
  status = { login: { state: 'checking' }, news: null };
}
