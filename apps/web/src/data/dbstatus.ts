import { useSyncExternalStore } from 'react';
import { db } from './db';
import { reportError } from '../errors';

/*
 * What can stop the local database from opening (decision D-054):
 * - another Movetrace tab still has the older version open ("blocked"), or
 * - opening failed outright.
 * Without this, every page would wait on the database and look like it never loads.
 */
export type DbProblem = null | 'blocked' | { failed: string };

let problem: DbProblem = null;
const listeners = new Set<() => void>();
function set(p: DbProblem) {
  problem = p;
  for (const l of listeners) l();
}

export function watchDatabase() {
  // A newer version of the app opened in another tab: let it upgrade, then load the new
  // version here too, instead of failing on a closed database.
  db.on('versionchange', () => {
    db.close();
    window.location.reload();
    return false;
  });
  db.on('blocked', () => set('blocked'));
  db.open()
    .then(() => set(null))
    .catch((err: unknown) => {
      reportError(err, 'Opening the database');
      set({ failed: err instanceof Error ? err.message : String(err) });
    });
}

export function useDbProblem(): DbProblem {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => problem,
  );
}
