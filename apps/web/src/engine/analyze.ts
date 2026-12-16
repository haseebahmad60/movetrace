import {
  findMistakes,
  pliesFromPgn,
  positionKey,
  type Game,
  type PositionAnalysis,
} from '@movetrace/core';
import { db, type StoredMistake } from '../db';
import { queueSync } from '../sync';
import { Engine } from './engine';

/** Search depth per position. Chosen by the Phase B benchmark (docs/decisions.md D-013). */
export const DEFAULT_DEPTH = 14;

/**
 * How many engines to run at once. Each engine is a single-threaded worker,
 * so we use one per CPU core, keeping one core free for the page itself.
 */
export function defaultPoolSize(): number {
  const cores = navigator.hardwareConcurrency || 2;
  return Math.max(1, Math.min(6, cores - 1));
}

/** Runs the engine on every position of one game and saves the evals and mistakes. */
export async function analyzeGame(engine: Engine, game: Game, depth: number): Promise<number> {
  const start = performance.now();
  const plies = pliesFromPgn(game.pgn);
  const fens = [...plies.map((p) => p.fenBefore), plies.at(-1)?.fenAfter ?? null];

  await engine.newGame();
  const positions: PositionAnalysis[] = [];
  for (const fen of fens) {
    if (!fen) continue;
    positions.push(await engine.analyze(fen, depth));
  }

  const mistakes: StoredMistake[] = findMistakes(game.id, plies, positions, game.color).map(
    (m) => ({ ...m, id: `${m.gameId}:${m.ply}` }),
  );
  const ms = Math.round(performance.now() - start);

  // One transaction: either the game's evals and mistakes are all saved, or none are.
  const tables = [db.analyses, db.mistakes, db.syncQueue, db.gameKeys];
  await db.transaction('rw', tables, async () => {
    await db.analyses.put({ gameId: game.id, depth, positions, analyzedAt: Date.now(), ms });
    // The position keys come free here, so deja vu never has to replay this game again.
    await db.gameKeys.put({ gameId: game.id, keys: plies.map((p) => positionKey(p.fenBefore)) });
    await db.mistakes.where('gameId').equals(game.id).delete();
    await db.mistakes.bulkPut(mistakes);
    await queueSync('game', { gameId: game.id });
  });
  return mistakes.length;
}

export interface AnalysisProgress {
  done: number;
  total: number;
  mistakes: number;
  elapsedMs: number;
  failed: number;
}

/**
 * Analyzes many games with a pool of engines. Each engine takes the next game from a
 * shared list until the list is empty. Games are independent, so this scales with cores.
 */
export async function analyzeGames(
  games: Game[],
  opts: {
    depth?: number;
    poolSize?: number;
    onProgress?: (p: AnalysisProgress) => void;
    signal?: AbortSignal;
  } = {},
): Promise<AnalysisProgress> {
  const depth = opts.depth ?? DEFAULT_DEPTH;
  const size = Math.min(opts.poolSize ?? defaultPoolSize(), games.length);
  const start = performance.now();
  const progress: AnalysisProgress = {
    done: 0,
    total: games.length,
    mistakes: 0,
    elapsedMs: 0,
    failed: 0,
  };
  const todo = [...games];
  const engines = Array.from({ length: size }, () => new Engine());

  async function workLoop(engine: Engine) {
    for (let game = todo.shift(); game; game = todo.shift()) {
      if (opts.signal?.aborted) return;
      try {
        // Await first, then add. "progress.mistakes += await x" would read the old
        // total before waiting, and parallel workers would overwrite each other's counts.
        const found = await analyzeGame(engine, game, depth);
        progress.mistakes += found;
      } catch (err) {
        console.error(`Analysis failed for ${game.id}`, err);
        progress.failed++;
      }
      progress.done++;
      progress.elapsedMs = Math.round(performance.now() - start);
      opts.onProgress?.({ ...progress });
    }
  }

  try {
    await Promise.all(engines.map(workLoop));
  } finally {
    engines.forEach((e) => e.terminate());
  }
  return progress;
}
