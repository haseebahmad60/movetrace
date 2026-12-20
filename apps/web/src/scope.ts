import { useSyncExternalStore } from 'react';
import type { Game } from '@movetrace/core';
import { db, type StoredMistake } from './db';

/*
 * The account filter in the header (D-078). With two or more Chess.com accounts imported,
 * stats, weak spots, puzzles, openings, deja vu and "Are you improving?" can be limited to
 * one of them. The choice lives in this browser (localStorage) and every loader reads it
 * when it runs; the app re-mounts the page when it changes, so nothing shows stale data.
 * Empty means every account. XP, level and the puzzle rating stay for the whole player.
 */

const KEY = 'movetrace:account';
const listeners = new Set<() => void>();

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

let current = typeof localStorage === 'undefined' ? '' : read();

/** The chosen account (lowercase username), or '' for all accounts. */
export function scopeAccount(): string {
  return current;
}

export function setScopeAccount(account: string) {
  current = account.toLowerCase();
  try {
    if (current) localStorage.setItem(KEY, current);
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: the choice lasts until the tab closes.
  }
  listeners.forEach((l) => l());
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

/**
 * The mistakes from the chosen account's games. A mistake restored from the server
 * without its game has no known account, so it shows only under "All accounts".
 */
export async function scopedMistakes(): Promise<StoredMistake[]> {
  const a = scopeAccount();
  if (!a) return db.mistakes.toArray();
  const ids = await db.games.where('account').equals(a).primaryKeys();
  return db.mistakes
    .where('gameId')
    .anyOf(ids as string[])
    .toArray();
}

/** The puzzle ids (mistake ids) of the chosen account, or null for all accounts. */
export async function scopedMistakeIds(): Promise<Set<string> | null> {
  if (!scopeAccount()) return null;
  return new Set((await scopedMistakes()).map((m) => m.id));
}
