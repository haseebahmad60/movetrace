import { useSyncExternalStore } from 'react';
import type { Game } from '@movetrace/core';
import { db } from '../data/db';
import { reportError } from '../errors';
import { engineCores } from './run';
import { workTime } from './work-clock';

/**
 * The deep scan that is running, kept outside any page (D-371), like the analysis run in
 * run.ts: it takes minutes, so you can leave the review and it goes on. One at a time,
 * because every scan already uses all the engines you allow.
 */
export type DeepRun =
  | { status: 'running'; game: Game; done: number; total: number; minutesLeft: number | null }
  | { status: 'failed'; game: Game; message: string }
  | { status: 'done'; game: Game };

let state: DeepRun | null = null;
let abort: AbortController | null = null;
const listeners = new Set<() => void>();

function set(next: DeepRun | null) {
  state = next;
  listeners.forEach((l) => l());
}

export async function startDeepScan(game: Game): Promise<void> {
  if (state?.status === 'running') return;
  const controller = new AbortController();
  abort = controller;
  set({ status: 'running', game, done: 0, total: 0, minutesLeft: null });
  try {
    // Loaded now and not with the page: the header needs only the state (D-276).
    const [engines, { analyzeDeep }] = await Promise.all([engineCores(), import('./review')]);
    let first: { at: number; done: number } | null = null;
    await analyzeDeep(
      game,
      ({ done, total }) => {
        if (controller.signal.aborted) return;
        first ??= { at: workTime(), done };
        const minutesLeft = timeLeft(workTime() - first.at, done - first.done, total - done);
        set({ status: 'running', game, done, total, minutesLeft });
      },
      { engines, signal: controller.signal },
    );
    if (!controller.signal.aborted) set({ status: 'done', game });
  } catch (err) {
    // Stopped by you: stopDeepScan has cleared the state, and another scan may be running.
    if (controller.signal.aborted) return;
    reportError(err, 'Deep scan');
    set({ status: 'failed', game, message: err instanceof Error ? err.message : String(err) });
  }
}

/** Whole minutes left at this run's speed. Null for the first positions, which say little. */
export function timeLeft(elapsedMs: number, done: number, left: number): number | null {
  if (done < 5) return null;
  return Math.max(1, Math.ceil((elapsedMs / done) * (left / 60_000)));
}

export function deepScanRunning(): boolean {
  return state?.status === 'running';
}

/** Resolves when no deep scan runs, or when `signal` stops the waiting (D-442). */
export function deepScanDone(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (deepScanRunning() && !signal.aborted) return;
      listeners.delete(check);
      signal.removeEventListener('abort', check);
      resolve();
    };
    listeners.add(check);
    signal.addEventListener('abort', check);
    check();
  });
}

/** Stops the scan. What it finished is kept, so starting again goes on from there. */
export function stopDeepScan() {
  abort?.abort();
  set(null);
}

/** Forgets a finished or failed scan, once its message was seen. */
export function dismissDeepScan() {
  if (state?.status !== 'running') set(null);
}

/** The games that have a saved deep scan. Reads only the index, not the scans (D-374). */
export async function deepScannedGames(): Promise<Set<string>> {
  return new Set(await db.gameReviews.orderBy('deep.depth').primaryKeys());
}

export function useDeepScan(): DeepRun | null {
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
