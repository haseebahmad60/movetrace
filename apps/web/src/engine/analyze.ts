import {
  drawAtEnd,
  errorTactics,
  findMistakes,
  gameFacts,
  pliesFromPgn,
  positionHistories,
  positionKey,
  scanGame,
  type ErrorTactics,
  type Game,
  type GamePly,
  type Mistake,
  type PositionAnalysis,
} from '@movetrace/core';
import { db, TACTIC_RULES, type GameAnalysis, type StoredMistake } from '../data/db';
import { stampAttempts } from '../account/attempt-stamps';
import { queueSync } from '../account/sync';
import { findBrilliant, secondBest, type FoundBrilliant } from './brilliant';
import { Engine, EngineError } from './engine';
import { goodMovesFor } from './good-moves';
import { DEFAULT_DEPTH, defaultPoolSize } from './settings';
import { workTime } from './work-clock';
import { reportError } from '../errors';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Runs the engine on every position of one game and saves the evals and mistakes. */
export async function analyzeGame(engine: Engine, game: Game): Promise<number> {
  const start = workTime();
  const plies = pliesFromPgn(game.pgn);
  // A game without moves (imported before D-196) still has one position: the start.
  const fens = [...plies.map((p) => p.fenBefore), plies.at(-1)?.fenAfter ?? START_FEN];

  const histories = positionHistories(plies);
  const draw = drawAtEnd(plies);

  await engine.newGame();
  const positions = await scanGame<PositionAnalysis>(plies, DEFAULT_DEPTH, async (i, depth) =>
    draw && i === plies.length
      ? { eval: { cp: 0 }, bestUci: null, pv: [], draw }
      : engine.analyze(fens[i]!, depth, undefined, histories[i]),
  );

  const mistakes = await mistakesOf(game, plies, positions, (m) =>
    goodMovesFor(engine, m, histories[m.ply]),
  );
  const brilliant = await findBrilliant(plies, positions, (i) =>
    secondBest(engine, fens[i]!, positions[i]!, histories[i]),
  );
  const ms = Math.round(workTime() - start);
  await saveAnalysis(game, plies, { positions, mistakes, ms, brilliant });
  return mistakes.length;
}

/** The player's mistakes in a scanned game, each with its number of good moves (D-550). */
export async function mistakesOf(
  game: Game,
  plies: GamePly[],
  positions: PositionAnalysis[],
  countGood: (m: Mistake) => Promise<number>,
): Promise<StoredMistake[]> {
  return Promise.all(
    storedMistakes(game, plies, positions).map(async (m) => ({
      ...m,
      goodMoves: await countGood(m),
    })),
  );
}

/** The mistakes as they are saved, still without the number of good moves. */
export function storedMistakes(
  game: Game,
  plies: GamePly[],
  positions: PositionAnalysis[],
): StoredMistake[] {
  return findMistakes(game.id, plies, positions, game.color, game.timeControl).map((m) => ({
    ...m,
    id: `${m.gameId}:${m.ply}`,
  }));
}

/** The position keys and the tactics of an analyzed game. */
export function readAnalysis(
  game: Game,
  plies: GamePly[],
  analysis: { depth: number; positions: PositionAnalysis[] },
) {
  const keys = plies.map((p) => positionKey(p.fenBefore));
  return { keys, byPly: nameTactics(game, analysis, keys) };
}

/**
 * Saves a game's evals and everything that comes from them. Returns what it saved.
 *
 * `instead` is for the review (D-551), which scans a game only when its analysis is missing or
 * too old: it says which analysis was there (null for none). If the game was removed or
 * analyzed meanwhile, nothing is saved and the answer is null.
 */
export async function saveAnalysis(
  game: Game,
  plies: GamePly[],
  {
    positions,
    mistakes,
    ms,
    brilliant,
  }: {
    positions: PositionAnalysis[];
    mistakes: StoredMistake[];
    ms: number;
    /** Left out by the review. The Games page looks for them then (D-645). */
    brilliant?: FoundBrilliant | null;
  },
  instead?: GameAnalysis | null,
): Promise<GameAnalysis | null> {
  const depth = DEFAULT_DEPTH;
  const { keys, byPly } = readAnalysis(game, plies, { depth, positions });

  // One transaction: either the game's evals and mistakes are all saved, or none are.
  const tables = [
    db.games,
    db.analyses,
    db.mistakes,
    db.syncQueue,
    db.gameKeys,
    db.attempts,
    db.brilliants,
  ];
  return db.transaction('rw', tables, async () => {
    const last = await db.analyses.get(game.id);
    if (
      instead !== undefined &&
      (last?.analyzedAt !== instead?.analyzedAt || !(await db.games.get(game.id)))
    )
      return null;
    // Attempts keep the old puzzles' kind and length before the mistakes change (D-074).
    await stampAttempts(await db.mistakes.where('gameId').equals(game.id).primaryKeys());
    // Later than every analysis this browser knows of, also when its clock is slow (D-273).
    const analyzedAt = Math.max(
      Date.now(),
      (last?.analyzedAt ?? 0) + 1,
      (last?.supersededAt ?? 0) + 1,
    );
    const saved: GameAnalysis = {
      gameId: game.id,
      depth,
      positions,
      analyzedAt,
      ms,
      history: true,
    };
    await db.analyses.put(saved);
    if (brilliant) await db.brilliants.put({ gameId: game.id, analyzedAt, ...brilliant });
    // The position keys come free here, so deja vu never has to replay this game again.
    await db.gameKeys.put({
      gameId: game.id,
      keys,
      ...(byPly && { tactics: { analyzedAt, byPly, rules: TACTIC_RULES } }),
    });
    await db.mistakes.where('gameId').equals(game.id).delete();
    await db.mistakes.bulkPut(mistakes);
    await queueSync('game', { gameId: game.id });
    return saved;
  });
}

/**
 * The tactics in both players' errors, for the comparison with opponents (D-250). Named here
 * they cost a few milliseconds more per game. Left for the home page, it was half a minute
 * of work at the first visit after a long analysis (D-322).
 */
function nameTactics(
  game: Game,
  analysis: { depth: number; positions: PositionAnalysis[] },
  keys: readonly string[],
): ErrorTactics | null {
  try {
    const facts = gameFacts(game, analysis, keys);
    return facts && errorTactics(facts, game.pgn, analysis.positions, keys);
  } catch (err) {
    // The analysis is worth more than the labels. tagTactics tries again later.
    reportError(err, 'Naming tactics');
    return null;
  }
}

/** A game the run could not analyze, and why. Shown on the Games page. */
export interface AnalysisFailure {
  gameId: string;
  message: string;
}

export interface AnalysisProgress {
  done: number;
  total: number;
  mistakes: number;
  elapsedMs: number;
  failed: number;
  /** The newest failures, at most MAX_FAILURES_SHOWN. */
  failures: AnalysisFailure[];
}

/** A game is tried this many times, each time on a fresh engine if the last one broke. */
export const MAX_TRIES = 2;
/** A worker slot gives up after this many engines in a row fail to start. */
export const MAX_START_FAILURES = 2;
const MAX_FAILURES_SHOWN = 20;

/**
 * Analyzes many games with a pool of engines. Each engine takes the next game from a
 * shared list until the list is empty. Games are independent, so this scales with cores.
 *
 * Failures (decision D-039):
 * - An engine that crashes or hangs is terminated and replaced, and the game is tried
 *   once more. A game that fails twice is marked failed with the reason, and the run
 *   goes on. Finished games are already saved, so nothing done is lost.
 * - An engine that can't start is retried once; if that fails too, the slot stops. When
 *   every slot has stopped, the games left are marked failed instead of waiting forever.
 * - Stop (the abort signal) terminates the engines at once, so the run ends right away.
 */
export async function analyzeGames(
  games: Game[],
  opts: {
    poolSize?: number;
    onProgress?: (p: AnalysisProgress) => void;
    signal?: AbortSignal;
    /** For tests: make engines with a fake worker or short timeouts. */
    createEngine?: () => Engine;
  } = {},
): Promise<AnalysisProgress> {
  const size = Math.max(1, Math.min(opts.poolSize ?? defaultPoolSize(), games.length));
  const createEngine = opts.createEngine ?? (() => new Engine({ worksFor: 'background' }));
  const start = workTime();
  const progress: AnalysisProgress = {
    done: 0,
    total: games.length,
    mistakes: 0,
    elapsedMs: 0,
    failed: 0,
    failures: [],
  };
  if (!games.length) return progress;
  const todo = [...games];
  const live = new Set<Engine>();
  const stopAll = () => live.forEach((e) => e.terminate());
  opts.signal?.addEventListener('abort', stopAll);

  function report() {
    progress.elapsedMs = Math.round(workTime() - start);
    opts.onProgress?.({ ...progress, failures: [...progress.failures] });
  }

  function fail(game: Game, message: string) {
    console.error(`Analysis failed for ${game.id}`);
    reportError(new Error(message), 'Analysis of a game');
    progress.failed++;
    progress.done++;
    progress.failures = [...progress.failures, { gameId: game.id, message }].slice(
      -MAX_FAILURES_SHOWN,
    );
    report();
  }

  /** Why the last engine failed to start, for the games that end up with no engine. */
  let startError: string | null = null;

  /** A started engine, or null if MAX_START_FAILURES engines in a row failed to start. */
  async function startEngine(): Promise<Engine | null> {
    for (let i = 0; i < MAX_START_FAILURES; i++) {
      if (opts.signal?.aborted) return null;
      const engine = createEngine();
      live.add(engine);
      try {
        await engine.whenReady();
        return engine;
      } catch (err) {
        live.delete(engine);
        engine.terminate();
        startError = `The engine could not start. ${err instanceof Error ? err.message : String(err)}`;
        reportError(err, 'Engine start');
      }
    }
    return null;
  }

  async function workLoop() {
    let engine = await startEngine();
    if (!engine) {
      return;
    }
    for (let game = todo.shift(); game; game = todo.shift()) {
      if (opts.signal?.aborted) {
        todo.unshift(game);
        break;
      }
      let lastError = '';
      let ok = false;
      for (let attempt = 1; attempt <= MAX_TRIES && !ok; attempt++) {
        if (!engine || engine.dead) {
          if (engine) live.delete(engine);
          engine = await startEngine();
          if (!engine) break;
        }
        try {
          // Await first, then add. "progress.mistakes += await x" would read the old
          // total before waiting, and parallel workers would overwrite each other's counts.
          const found = await analyzeGame(engine, game);
          progress.mistakes += found;
          ok = true;
        } catch (err) {
          if (opts.signal?.aborted) {
            todo.unshift(game);
            return;
          }
          lastError = err instanceof Error ? err.message : String(err);
          // Not an engine problem (a broken PGN, say): trying again won't help.
          if (!(err instanceof EngineError) || !err.recoverable) break;
        }
      }
      if (ok) {
        progress.done++;
        report();
      } else if (!engine) {
        // This slot can't get an engine any more. Hand the game back to the others.
        todo.unshift(game);
        startError ??= lastError || 'The engine stopped and could not be restarted.';
        return;
      } else {
        fail(game, lastError);
      }
    }
    if (engine) {
      live.delete(engine);
      engine.terminate();
    }
  }

  try {
    await Promise.all(Array.from({ length: size }, workLoop));
    // Every slot gave up on its engine: say so for each game that was left.
    if (!opts.signal?.aborted) {
      for (let game = todo.shift(); game; game = todo.shift())
        fail(game, startError ?? 'The engine could not start.');
    }
  } finally {
    opts.signal?.removeEventListener('abort', stopAll);
    stopAll();
  }
  report();
  return progress;
}
