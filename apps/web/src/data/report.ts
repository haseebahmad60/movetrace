import { useEffect, useState } from 'react';
import { useAnalysisRun } from '../engine/run';
import { reportError } from '../errors';
import { dataGeneration, useDataGeneration } from './generation';

/** While games are analyzed, a report rests this many times as long as it took. */
const REST = 10;
/** Changes often come in a row: wait for the next one. */
const PAUSE_MS = 1_000;

/** A report that was made: how long it took, and when it was ready. */
export interface Made {
  took: number;
  readyAt: number;
}

/**
 * How long to wait before a report is made again because the data changed. An analysis changes
 * it every few seconds. With thousands of games, making every report again each time took
 * longer than the analysis itself, and the work piled up in the worker (D-533).
 */
export function restTime({ took, readyAt }: Made, analyzing: boolean, now = Date.now()): number {
  return Math.max(PAUSE_MS, analyzing ? readyAt + REST * took - now : 0);
}

/**
 * Loads a report and loads it again when games or mistakes change. Not a
 * live query, because these save what they worked out (position keys, tactics).
 */
export function useReport<T>(load: () => Promise<T>, where: string): T | undefined {
  const [last, setLast] = useState<(Made & { data?: T; generation: number }) | null>(null);
  const { running } = useAnalysisRun();
  // Only the first change after a report starts the clock. The next ones don't set it back.
  const stale = useDataGeneration() !== last?.generation;
  useEffect(() => {
    if (!stale) return;
    let cancelled = false;
    const make = async () => {
      const start = Date.now();
      const generation = dataGeneration();
      const data = await load().catch((err: unknown) => {
        reportError(err, where);
        return last?.data;
      });
      const readyAt = Date.now();
      if (!cancelled) setLast({ data, generation, took: readyAt - start, readyAt });
    };
    const timer = setTimeout(() => void make(), last ? restTime(last, running) : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [stale, last, running, load, where]);
  return last?.data;
}
