import { useSyncExternalStore } from 'react';
import Dexie, { type ObservabilitySet } from 'dexie';

/**
 * Goes up every time the games, mistakes or analyses tables change, in this tab or another one.
 * Dexie's "storagemutated" event reports every committed write, with the tables it
 * touched, also from other tabs. Counting rows (the old check) missed a game whose PGN
 * changed or a reanalysis that found the same number of different mistakes.
 */
let generation = 0;
const generationListeners = new Set<() => void>();
const WATCHED = /^idb:\/\/movetrace\/(games|mistakes|analyses)\//;

Dexie.on('storagemutated', (parts: ObservabilitySet) => {
  if (Object.keys(parts).some((k) => WATCHED.test(k))) dataChanged();
});

/**
 * Tells the pages about new data by hand. The check of repeated positions (D-520) saves every
 * few seconds, and working everything out again that often would cost more than the check.
 */
export function dataChanged() {
  generation++;
  generationListeners.forEach((l) => l());
}

export function dataGeneration(): number {
  return generation;
}

/** The generation as React state, so a page can reload when the data changes. */
export function useDataGeneration(): number {
  return useSyncExternalStore(
    (l) => {
      generationListeners.add(l);
      return () => {
        generationListeners.delete(l);
      };
    },
    () => generation,
  );
}
