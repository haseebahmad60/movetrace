import { useSyncExternalStore } from 'react';

/*
 * Small choices that belong to this browser (D-341): how the board looks, and a few switches.
 * They live in localStorage and not in IndexedDB, because a board needs them before its first
 * paint. They are not synced: a phone and a laptop may differ. The first value of each is
 * what a new player gets.
 */
const PREFS = {
  boardColors: { key: 'movetrace:board', values: ['wood', 'brown', 'green', 'gray'] },
  coordinates: { key: 'movetrace:coordinates', values: ['on', 'off'] },
  /** Dots on the squares a picked-up piece can go to. */
  moveDots: { key: 'movetrace:move-dots', values: ['on', 'off'] },
  /** The next puzzle by itself after a solve (D-221). */
  autoNext: { key: 'movetrace:auto-next', values: ['on', 'off'] },
  /** Puzzles done before, between the new ones (D-652). */
  repeats: { key: 'movetrace:repeats', values: ['off', 'on'] },
  /** In a position you play on from, the other side's moves are yours too (D-650). */
  bothSides: { key: 'movetrace:both-sides', values: ['off', 'on'] },
  /** The engine's score and best line beside a board (D-050). */
  liveEngine: { key: 'movetrace-live-engine', values: ['on', 'off'] },
  /** What to do with Chess.com when the app opens (D-346). */
  onOpen: { key: 'movetrace:on-open', values: ['nothing', 'import', 'analyze'] },
  /** Which games an analysis takes (D-641). */
  analyzeOnly: {
    key: 'movetrace:analyze-only',
    values: ['all', 'rapid', 'blitz', 'bullet', 'daily'],
  },
  /** From which hour on this browser may remind of puzzles (D-615). */
  reminder: { key: 'movetrace:reminder', values: ['off', '9', '13', '18', '21'] },
} as const;

export type PrefName = keyof typeof PREFS;
export type PrefValue<N extends PrefName> = (typeof PREFS)[N]['values'][number];

/** Choices the browser would not save (private mode): they last until the tab closes. */
const unsaved = new Map<string, string>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

/** What the player chose, or null when they never did. */
function chosen<N extends PrefName>(name: N): PrefValue<N> | null {
  const { key, values } = PREFS[name];
  let value = unsaved.get(key) ?? null;
  try {
    value ??= localStorage.getItem(key);
  } catch {
    // No storage at all: the first value.
  }
  return (values as readonly string[]).includes(value ?? '') ? (value as PrefValue<N>) : null;
}

export function pref<N extends PrefName>(name: N): PrefValue<N> {
  return chosen(name) ?? PREFS[name].values[0];
}

export function setPref<N extends PrefName>(name: N, value: PrefValue<N>) {
  const { key } = PREFS[name];
  try {
    localStorage.setItem(key, value);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, value);
  }
  tell();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener('storage', l);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', l);
  };
};

/** A choice as React state. Every part of the page that shows it follows, also in other tabs. */
export function usePref<N extends PrefName>(name: N): PrefValue<N> {
  return useSyncExternalStore(subscribe, () => pref(name));
}

/** Whether the player ever chose. A question about it is only asked until then (D-527). */
export function isChosen(name: PrefName): boolean {
  return chosen(name) !== null;
}

export function useIsChosen(name: PrefName): boolean {
  return useSyncExternalStore(subscribe, () => isChosen(name));
}
