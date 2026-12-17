import { useSyncExternalStore } from 'react';
import type { Game } from '@movetrace/core';
import { MAX_ENGINES } from '../backup-schema';
import { db } from '../db';
import { analyzeGames, defaultPoolSize, type AnalysisProgress } from './analyze';

/**
 * How many engines to run at once: the user's choice in Settings, else one per spare core.
 * Always a whole number from 1 to the machine's cores (at most MAX_ENGINES), whatever is
 * stored: a damaged setting must never start dozens of Stockfish workers (D-062).
 */
export async function engineCores(): Promise<number> {
  const row = await db.settings.get('engineCores');
  return typeof row?.value === 'number' ? clampEngines(row.value) : defaultPoolSize();
}

export function clampEngines(n: number): number {
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(Math.floor(n), cores, MAX_ENGINES));
}

export async function setEngineCores(n: number) {
  await db.settings.put({ key: 'engineCores', value: clampEngines(n) });
}

/**
 * The analysis run, kept outside any page. Before, it lived in the Games page, so leaving
 * that page hid the progress and the Stop button. Now any page (and the header) can show
 * it, and it keeps going while you look around (Nielsen heuristic 1, visibility of status).
 */
export interface RunState {
  running: boolean;
  progress: AnalysisProgress | null;
}

let state: RunState = { running: false, progress: null };
let abort: AbortController | null = null;
const listeners = new Set<() => void>();

function set(next: RunState) {
  state = next;
  listeners.forEach((l) => l());
}

export function startAnalysis(games: Game[]) {
  if (state.running || !games.length) return;
  abort = new AbortController();
  set({
    running: true,
    progress: {
      done: 0,
      total: games.length,
      mistakes: 0,
      elapsedMs: 0,
      failed: 0,
      failures: [],
    },
  });
  const signal = abort.signal;
  void engineCores()
    .then((poolSize) =>
      analyzeGames(games, {
        poolSize,
        signal,
        onProgress: (p) => set({ running: true, progress: p }),
      }),
    )
    .catch((err: unknown) => {
      // analyzeGames reports per-game failures itself; this is for anything unexpected.
      console.error('Analysis run failed', err);
    })
    .finally(() => set({ running: false, progress: state.progress }));
}

export function stopAnalysis() {
  abort?.abort();
}

/** Rough minutes left, from the average time per finished game. Null until one is done. */
export function minutesLeft(p: AnalysisProgress): number | null {
  if (!p.done) return null;
  return Math.ceil(((p.elapsedMs / p.done) * (p.total - p.done)) / 60_000);
}

export function useAnalysisRun(): RunState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => state,
  );
}
