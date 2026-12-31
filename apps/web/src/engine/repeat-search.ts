import { db, type PositionEval } from '../data/db';
import { reportError } from '../errors';
import { Engine } from './engine';
import { enginesSearching } from './work-clock';
import { DEFAULT_DEPTH } from './settings';

/** Positions searched before the answers are saved and the free engines counted again. */
const ROUND = 40;
/** Failures in a row that end the check. One position that breaks an engine is left out. */
const MAX_FAILURES = 2;

/**
 * Searches single positions at the depth of the analysis and saves what the engine says
 * (D-520). `engines` is how many the player allows at once. The check leaves them to anything
 * else that searches, an analysis or a puzzle, but always uses one.
 */
export async function searchPositions(
  keys: readonly string[],
  opts: {
    engines: number;
    signal: AbortSignal;
    onProgress: (done: number) => void;
    /** For tests: an engine without Stockfish. */
    createEngine?: () => Engine;
  },
): Promise<void> {
  const { signal, createEngine = () => new Engine({ worksFor: 'background' }) } = opts;
  const engines: Engine[] = [];
  const stopAll = () => engines.forEach((e) => e.terminate());
  signal.addEventListener('abort', stopAll);
  let failures = 0;
  try {
    for (let done = 0; done < keys.length && !signal.aborted; done += ROUND) {
      // A sync can bring answers from another device meanwhile (D-631).
      const round = keys.slice(done, done + ROUND);
      const have = await db.positionEvals.bulkGet(round);
      const todo = round.filter((_, k) => !have[k]);
      const room = todo.length && Math.max(1, opts.engines - enginesSearching());
      while (engines.length > room) engines.pop()!.terminate();
      while (engines.length < room) engines.push(createEngine());
      const found: PositionEval[] = [];
      await Promise.all(
        engines.map(async (_, slot) => {
          for (let key = todo.shift(); key && !signal.aborted; key = todo.shift()) {
            try {
              const answer = await engines[slot]!.analyze(`${key} 0 1`, DEFAULT_DEPTH);
              found.push({ key, eval: answer.eval, bestUci: answer.bestUci, pv: answer.pv });
              failures = 0;
            } catch (err) {
              // Stopping terminates the engines, which rejects the running searches.
              if (signal.aborted) return;
              if (++failures >= MAX_FAILURES) throw err;
              reportError(err, 'Check of a repeated position');
              engines[slot]!.terminate();
              engines[slot] = createEngine();
            }
          }
        }),
      );
      await db.positionEvals.bulkPut(found);
      opts.onProgress(Math.min(done + ROUND, keys.length));
    }
  } finally {
    signal.removeEventListener('abort', stopAll);
    stopAll();
  }
}
