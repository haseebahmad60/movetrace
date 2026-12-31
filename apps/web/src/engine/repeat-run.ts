import { useEffect, useSyncExternalStore } from 'react';
import { syncSoon } from '../account/sync';
import { db } from '../data/db';
import { reportError } from '../errors';
import { dataChanged } from '../data/generation';
import { heavy } from '../data/heavy';
import { timeLeft } from './deep';
import { engineCores } from './run';
import { isTouch } from '../ui/screen-on';
import { workTime } from './work-clock';

/**
 * The check of the moves you repeat (D-520), kept outside any page like the analysis run. It
 * starts by itself after an import and on the pages that need its answers.
 */
export interface RepeatCheck {
  status: 'idle' | 'running' | 'stopped' | 'failed';
  /** How many games it covers. */
  games: number;
  /** Positions searched, of how many. No total until your games are read. */
  done: number;
  total: number;
  minutesLeft: number | null;
}

const IDLE: RepeatCheck = { status: 'idle', games: 0, done: 0, total: 0, minutesLeft: null };

let state = IDLE;
let abort: AbortController | null = null;
const listeners = new Set<() => void>();

function set(next: RepeatCheck) {
  state = next;
  listeners.forEach((l) => l());
}

/**
 * The pages read the new answers after this many positions, then after four times as many,
 * and at the end: the positions you reach most are searched first.
 */
const FIRST_LOOK = 100;

/** Starts the check, or goes on where it stopped. With nothing to check it ends at once. */
export async function startRepeatCheck(): Promise<void> {
  if (state.status === 'running') return;
  const controller = new AbortController();
  abort = controller;
  set({ ...IDLE, status: 'running' });
  try {
    await check(controller.signal);
    if (!controller.signal.aborted) set(IDLE);
  } catch (err) {
    if (controller.signal.aborted) return;
    reportError(err, 'Check of repeated positions');
    set({ ...state, status: 'failed' });
  }
}

async function check(signal: AbortSignal): Promise<void> {
  let known = await db.positionEvals.count();
  const asked = new Set<string>();
  // Two tabs take turns, so they never search the same positions.
  await oneTab(async () => {
    for (;;) {
      const now = await db.positionEvals.count();
      if (now !== known) dataChanged();
      known = now;
      if (signal.aborted) return;
      // Asked again after each pass: games may have come in meanwhile, or another account.
      const open = await heavy.openRepeats();
      const keys = open.keys.filter((k) => !asked.has(k));
      if (!keys.length) return;
      keys.forEach((k) => asked.add(k));
      await search(keys, open.games, signal);
      // The player's other devices needn't search them again (D-631).
      syncSoon();
    }
  });
}

async function search(keys: string[], games: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return;
  const total = keys.length;
  set({ ...IDLE, status: 'running', games, total });
  // Loaded now and not with the page, like the analysis (D-276).
  const [allowed, { searchPositions }] = await Promise.all([
    engineCores(),
    import('./repeat-search'),
  ]);
  // Nobody asked for this. On a phone it leaves half of the engines alone, which also keeps the
  // phone cooler: a hot one slows down for everything (D-633).
  const engines = isTouch() ? Math.ceil(allowed / 2) : allowed;
  const start = workTime();
  let look = FIRST_LOOK;
  await searchPositions(keys, {
    engines,
    signal,
    onProgress: (done) => {
      if (signal.aborted) return;
      const minutesLeft = timeLeft(workTime() - start, done, total - done);
      set({ status: 'running', games, done, total, minutesLeft });
      if (done < look || done === total) return;
      look *= 4;
      dataChanged();
    },
  });
}

function oneTab(fn: () => Promise<void>): Promise<void> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? locks.request('movetrace-repeat-check', fn) : fn();
}

/** Stops the check. What it found is kept, and the next start goes on from there. */
export function stopRepeatCheck() {
  abort?.abort();
  set({ ...state, status: 'stopped' });
}

export function useRepeatCheck(): RepeatCheck {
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

/** For a page that needs the answers: starts the check, unless the player stopped it. */
export function useRepeats(): RepeatCheck {
  useEffect(() => {
    if (state.status === 'idle') void startRepeatCheck();
  }, []);
  return useRepeatCheck();
}
