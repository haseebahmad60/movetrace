import { useSyncExternalStore } from 'react';
import type { Game } from '@movetrace/core';
import { db, type PuzzleAttempt, type StoredMistake } from './db';

/*
 * Which Chess.com account the app is about (D-078, D-360). With two or more accounts
 * imported, stats, weak spots, puzzles, openings, deja vu and "Are you improving?" show one
 * of them, unless the player chose all together. The choice lives in this browser
 * (localStorage) and every loader reads it when it runs; the app re-mounts the page when it
 * changes, so nothing shows stale data. XP, level, streak and the puzzle rating stay for the
 * whole player.
 */

const KEY = 'movetrace:account';
/** Saved for "All accounts". Nothing saved means that nobody chose yet (chooseAccount). */
const ALL = '*';
const listeners = new Set<() => void>();

function read(): string | null {
  try {
    return localStorage.getItem(KEY) || null;
  } catch {
    return null;
  }
}

/** Null until somebody chose. Until then every account counts, as with ALL. */
let current = typeof localStorage === 'undefined' ? null : read();

function set(next: string | null) {
  if (next === current) return;
  current = next;
  try {
    if (next) localStorage.setItem(KEY, next);
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: the choice lasts until the tab closes.
  }
  listeners.forEach((l) => l());
}

/** The chosen account (lowercase username), or '' for all accounts. */
export function scopeAccount(): string {
  return current === ALL ? '' : (current ?? '');
}

/** The player's choice. '' means all accounts together. */
export const setScopeAccount = (account: string) => set(account.toLowerCase() || ALL);

/** Forgets the choice, for example because that account was removed. */
export const forgetScopeAccount = () => set(null);

/** After importing an account: show it, unless the player wants all of them together. */
export function showImported(account: string) {
  if (current !== ALL) setScopeAccount(account.trim());
}

/**
 * Picks an account when two or more are here and nobody chose one (D-360): the one with the
 * most games, or with the most puzzles in a browser that has no games yet. The sample games
 * only count when there is nothing else.
 */
export async function chooseAccount(): Promise<void> {
  if (current !== null) return;
  const all = await db.accounts.toArray();
  if (all.length < 2) return;
  const own = all.filter((a) => !a.sample);
  const names = (own.length ? own : all)
    .sort((a, b) => (b.lastImportedAt ?? 0) - (a.lastImportedAt ?? 0))
    .map((a) => a.username.toLowerCase());
  let counts = await Promise.all(names.map((n) => db.games.where('account').equals(n).count()));
  if (!counts.some(Boolean)) {
    const owners = (await db.mistakes.toArray()).map((m) => m.account);
    counts = names.map((n) => owners.filter((o) => o === n).length);
  }
  const most = Math.max(...counts);
  // The player may have chosen meanwhile.
  if (most > 0 && current === null) setScopeAccount(names[counts.indexOf(most)]!);
}

/**
 * Own accounts whose games are not in this browser: they came with a login, which brings the
 * puzzles and no games (D-630). The account on the page comes first. When that one has its
 * games, there is nothing to say.
 */
export async function accountsWithoutGames(): Promise<string[]> {
  const names: string[] = [];
  for (const { username, lastImportedAt, sample } of await db.accounts.toArray())
    if (!sample && lastImportedAt === null)
      if (!(await db.games.where('account').equals(username).count())) names.push(username);
  const shown = scopeAccount();
  if (!shown) return names;
  return names.includes(shown) ? [shown, ...names.filter((n) => n !== shown)] : [];
}

export function useScopeAccount(): string {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, scopeAccount);
}

/** The games of the chosen account (all games when none is chosen). */
export async function scopedGames(): Promise<Game[]> {
  const a = scopeAccount();
  return a ? db.games.where('account').equals(a).toArray() : db.games.toArray();
}

/** The games of the chosen account, newest first. */
export async function scopedGamesNewestFirst(): Promise<Game[]> {
  const games = await scopedGames();
  return games.sort((x, y) => y.playedAt - x.playedAt);
}

/** The ids of the same games. Quick, because the indexes answer it and no game is read. */
export async function scopedGameIdsNewestFirst(): Promise<string[]> {
  const a = scopeAccount();
  const ids = await db.games.orderBy('playedAt').reverse().primaryKeys();
  if (!a) return ids;
  const own = new Set<string>(await db.games.where('account').equals(a).primaryKeys());
  return ids.filter((id) => own.has(id));
}

/**
 * The mistakes of the chosen account. One that the server sent says whose it is, so it counts
 * without its game too (D-361). Only a mistake with neither shows under "All accounts" alone.
 * `only` reads just the ones with these ids.
 */
export async function scopedMistakes(only?: readonly string[]): Promise<StoredMistake[]> {
  const a = scopeAccount();
  const all = only
    ? (await db.mistakes.bulkGet([...only])).filter((m) => m !== undefined)
    : await db.mistakes.toArray();
  if (!a) return all;
  const ids = new Set<string>(await db.games.where('account').equals(a).primaryKeys());
  return all.filter((m) => (m.account ? m.account === a : ids.has(m.gameId)));
}

/**
 * The tries without those at another account's puzzles. A try whose game is not here can't be
 * told apart, so it counts.
 */
export async function scopedAttempts(): Promise<PuzzleAttempt[]> {
  const a = scopeAccount();
  const attempts = await db.attempts.toArray();
  if (!a) return attempts;
  const [games, mistakes] = await Promise.all([
    db.games.where('account').notEqual(a).primaryKeys(),
    db.mistakes.filter((m) => m.account !== undefined && m.account !== a).primaryKeys(),
  ]);
  const otherGames = new Set<string>(games);
  const otherPuzzles = new Set<string>(mistakes);
  return attempts.filter(
    ({ puzzleId: id }) =>
      !otherPuzzles.has(id) && !otherGames.has(id.slice(0, id.lastIndexOf(':'))),
  );
}

/** The newest games of the chosen account, for the level that puzzles start at. */
export async function newestGames(limit: number): Promise<Game[]> {
  const a = scopeAccount();
  return db.games
    .orderBy('playedAt')
    .reverse()
    .filter((g) => !a || g.account === a)
    .limit(limit)
    .toArray();
}

/** The puzzle ids (mistake ids) of the chosen account, or null for all accounts. */
export async function scopedMistakeIds(): Promise<Set<string> | null> {
  if (!scopeAccount()) return null;
  return new Set((await scopedMistakes()).map((m) => m.id));
}
