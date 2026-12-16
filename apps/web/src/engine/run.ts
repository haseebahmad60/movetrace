import { useSyncExternalStore } from 'react';
import type { Game } from '@movetrace/core';
import { analyzeGames, type AnalysisProgress } from './analyze';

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
    progress: { done: 0, total: games.length, mistakes: 0, elapsedMs: 0, failed: 0 },
  });
  void analyzeGames(games, {
    signal: abort.signal,
    onProgress: (p) => set({ running: true, progress: p }),
  }).finally(() => set({ running: false, progress: state.progress }));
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
