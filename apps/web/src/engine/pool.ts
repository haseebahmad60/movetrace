import { EngineError, type Engine } from './engine';

/** Each job is tried this many times, each time on a fresh engine after a failure. */
export const POOL_TRIES = 2;

export interface EnginePool {
  /** Runs one job on the next free engine. Jobs start in the order they are asked for. */
  run: <T>(job: (engine: Engine) => Promise<T>) => Promise<T>;
  /** Stops every engine. Jobs that still wait are given up. */
  close: () => void;
}

/**
 * Several engines sharing the work on one game (D-064, D-551). An engine that crashes or hangs
 * is replaced, and its job is tried again. A job that fails POOL_TRIES times fails for good,
 * and so does one on an engine that can't start at all. `signal` stops all engines at once,
 * also in the middle of a search.
 */
export function openPool(
  createEngine: () => Engine,
  size: number,
  opts: { signal?: AbortSignal; onRestart?: () => void } = {},
): EnginePool {
  const { signal, onRestart } = opts;
  const stopped = () => new DOMException('Stopped', 'AbortError');
  /** Started when there is work for it, so a game with little to do starts few. */
  const engines: (Engine | undefined)[] = new Array<undefined>(size).fill(undefined);
  const free = engines.map((_, slot) => slot);
  const waiting: ((slot: number) => void)[] = [];
  let closed = false;

  const close = () => {
    closed = true;
    for (const e of engines) e?.terminate();
  };
  signal?.addEventListener('abort', close);
  if (signal?.aborted) close();

  const take = () =>
    new Promise<number>((resolve) => {
      const slot = free.shift();
      if (slot === undefined) waiting.push(resolve);
      else resolve(slot);
    });
  const giveBack = (slot: number) => {
    const next = waiting.shift();
    if (next) next(slot);
    else free.push(slot);
  };

  return {
    close: () => {
      signal?.removeEventListener('abort', close);
      close();
    },
    run: async (job) => {
      const slot = await take();
      try {
        for (let attempt = 1; ; attempt++) {
          if (closed) throw stopped();
          const engine = (engines[slot] ??= createEngine());
          try {
            return await job(engine);
          } catch (err) {
            if (closed) throw stopped();
            const recoverable = err instanceof EngineError && err.recoverable;
            if (!recoverable || attempt >= POOL_TRIES) throw err;
            engine.terminate();
            engines[slot] = undefined;
            onRestart?.();
          }
        }
      } finally {
        giveBack(slot);
      }
    },
  };
}
