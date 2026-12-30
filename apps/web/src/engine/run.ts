import { useSyncExternalStore } from 'react';
import type { Game } from '@movetrace/core';
import { MAX_ENGINES } from '../settings/backup-schema';
import { db } from '../data/db';
import type { AnalysisProgress } from './analyze';
import { deepScanDone } from './deep';
import { defaultPoolSize } from './settings';
import { rememberRun, unfinishedGames } from './unfinished';
import { reportError } from '../errors';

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
/** Engines in the current run: the time left is measured per game across all of them. */
let runEngines = 1;
let abort: AbortController | null = null;
const listeners = new Set<() => void>();

function set(next: RunState) {
  state = next;
  listeners.forEach((l) => l());
}

/** One start analyzes at most this many games, newest first, so the first results come fast. */
export const BATCH = 50;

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
  const forget = rememberRun(games);
  // Tells the other tabs that a run goes on. See resumeAnalysis.
  void navigator.locks?.request(LOCK, { mode: 'shared' }, analysisDone);
  // A deep scan already uses every engine you allow, so the games wait for it (D-442).
  void deepScanDone(signal)
    // Loaded now and not with the page: only an analysis needs it (D-276).
    .then(() => Promise.all([engineCores(), import('./analyze')]))
    .then(([poolSize, { analyzeGames }]) => {
      runEngines = poolSize;
      return analyzeGames(games, {
        poolSize,
        signal,
        onProgress: (p) => {
          set({ running: true, progress: p });
          const perGame = secondsPerGame(p, poolSize);
          if (perGame !== null) saveSpeed(perGame);
        },
      });
    })
    .catch((err: unknown) => {
      // analyzeGames reports per-game failures itself; this is for anything unexpected.
      reportError(err, 'Analysis run');
    })
    .finally(() => {
      forget();
      set({ running: false, progress: state.progress });
    });
}

const LOCK = 'movetrace-analysis';

/**
 * Goes on with a run that ended because the page was closed or thrown away (D-611). Not when
 * the player pressed Stop, and not while another tab is still at it.
 */
export async function resumeAnalysis(): Promise<void> {
  await navigator.locks?.request(LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    startAnalysis(await unfinishedGames());
    await analysisDone();
  });
}

export function analysisRunning(): boolean {
  return state.running;
}

/** Resolves once no analysis runs. */
export function analysisDone(): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (state.running) return;
      listeners.delete(check);
      resolve();
    };
    listeners.add(check);
    check();
  });
}

export function stopAnalysis() {
  abort?.abort();
}

/**
 * Seconds of wall-clock time per game in this run, measured from the first finished game.
 * The engines start together, so when the first game is done every engine is about one
 * game in: until all of them have finished one, elapsed time counts for `engines` games.
 */
export function secondsPerGame(p: AnalysisProgress, engines: number): number | null {
  if (!p.done) return null;
  return p.elapsedMs / 1000 / Math.max(p.done, Math.min(engines, p.total));
}

/** Minutes left, from the measured speed. Null until the first game is done. */
export function minutesLeft(p: AnalysisProgress): number | null {
  const perGame = secondsPerGame(p, runEngines);
  if (perGame === null) return null;
  return Math.max(1, Math.ceil((perGame * (p.total - p.done)) / 60));
}

const SPEED_KEY = 'movetrace:secondsPerGame';

/** Remembers this computer's speed, so the next estimate starts from it. */
function saveSpeed(perGame: number) {
  try {
    localStorage.setItem(SPEED_KEY, String(Math.round(perGame * 10) / 10));
  } catch {
    // Private mode or storage full: the estimate falls back to the benchmark.
  }
}

/** Seconds per game measured in the last run on this computer, or null before any run. */
export function measuredSecondsPerGame(): number | null {
  try {
    const v = Number(localStorage.getItem(SPEED_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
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
