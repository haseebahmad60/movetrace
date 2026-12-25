import { useEffect, useState } from 'react';
import {
  drawAtEnd,
  hasRepetition,
  pliesFromPgn,
  positionHistories,
  positionKey,
  type Game,
  type ReviewPosition,
} from '@movetrace/core';
import { db, type DeepScan, type GameReviewAnalysis } from '../db';
import { DEEP_SCAN, DEFAULT_DEPTH, type ScanSettings } from './settings';
import { countReview } from './analyze';
import { Engine, EngineError, type WorkerFactory } from './engine';
import { engineCores } from './run';
import { reportError } from '../errors';

/**
 * The game review's own analysis (decision D-052). Like Chess.com's Game Review, the whole
 * game is analyzed first, with a progress bar, and the review only opens when it is done,
 * so nothing waits on the engine while you step through the moves.
 *
 * It runs with MultiPV 2 (the best and the second-best move), which brilliant and great
 * moves need. That doubles the work, so only the review does it; the normal analysis of
 * all games stays fast. Several engines share the positions, one per allowed core.
 */
export const REVIEW_DEPTH = DEFAULT_DEPTH;

export interface ReviewProgress {
  done: number;
  total: number;
  /** How many times an engine crashed or hung and was replaced (D-064). */
  restarts: number;
}

/** Each position is tried this many times, each time on a fresh engine after a failure. */
export const REVIEW_TRIES = 2;

/**
 * Positions already analyzed for a game whose review did not finish, kept for this page
 * session. "Try again" then only analyzes what is missing (D-064).
 */
const unfinished = new Map<string, (ReviewPosition | undefined)[]>();

interface ReviewOptions {
  engines?: number;
  createWorker?: WorkerFactory;
  signal?: AbortSignal;
  moveTimeoutMs?: number;
}

/**
 * Analyzes every position of a game for the review, several engines sharing the work.
 *
 * Recovery (D-064), like the main analysis pool (D-039):
 * - An engine that crashes or hangs on a position is replaced by a new one, and that
 *   position is tried again. A position that fails REVIEW_TRIES times stops the review.
 * - An engine that can't start at all (no WebAssembly) stops the review at once.
 * - Finished positions are never thrown away: if the review stops, they are kept, and
 *   the next try starts from where it stopped.
 * - Cancelling (leaving the page) terminates every worker at once, mid-search too.
 */
async function searchGame(
  game: Game,
  scan: ScanSettings,
  onProgress: (p: ReviewProgress) => void,
  opts: ReviewOptions,
): Promise<ReviewPosition[]> {
  const plies = pliesFromPgn(game.pgn);
  const fens = plies.length ? [...plies.map((p) => p.fenBefore), plies.at(-1)!.fenAfter] : [];
  const histories = positionHistories(plies);
  const draw = drawAtEnd(plies);
  const key = `${game.id}@${scan.depth}`;
  const kept = unfinished.get(key);
  const positions: (ReviewPosition | undefined)[] =
    kept?.length === fens.length ? kept : new Array(fens.length);
  unfinished.set(key, positions);
  // A draw by the rules needs no engine, and the engine would not see it (D-274).
  if (draw)
    positions[plies.length] = { eval: { cp: 0 }, bestUci: null, pv: [], second: null, draw };
  const todo = fens.map((_, i) => i).filter((i) => !positions[i]);
  const count = Math.max(1, Math.min(opts.engines ?? (await engineCores()), todo.length || 1));
  const make = () =>
    new Engine({
      multiPv: 2,
      createWorker: opts.createWorker,
      moveTimeoutMs: opts.moveTimeoutMs ?? scan.moveTimeoutMs,
    });
  const engines = Array.from({ length: count }, make);
  const aborted = () => new DOMException('Stopped', 'AbortError');
  // Leaving the page stops every engine now, not after its current position.
  const stopAll = () => engines.forEach((e) => e.terminate());
  opts.signal?.addEventListener('abort', stopAll);

  let next = 0;
  let done = fens.length - todo.length;
  let restarts = 0;
  const report = () => onProgress({ done, total: fens.length, restarts });
  report();

  try {
    await Promise.all(
      engines.map(async (_, slot) => {
        while (next < todo.length) {
          if (opts.signal?.aborted) throw aborted();
          const i = todo[next++]!;
          for (let attempt = 1; ; attempt++) {
            try {
              const r = await engines[slot]!.analyze(
                fens[i]!,
                scan.depth,
                undefined,
                histories[i],
                scan.nodes,
              );
              positions[i] = {
                eval: r.eval,
                bestUci: r.bestUci,
                pv: r.pv,
                second: r.second ?? null,
              };
              break;
            } catch (err) {
              if (opts.signal?.aborted) throw aborted();
              const recoverable = err instanceof EngineError && err.recoverable;
              if (!recoverable || attempt >= REVIEW_TRIES) throw err;
              engines[slot]!.terminate();
              engines[slot] = make();
              restarts++;
              report();
            }
          }
          done++;
          report();
        }
      }),
    );
  } finally {
    opts.signal?.removeEventListener('abort', stopAll);
    for (const e of engines) e.terminate();
  }

  unfinished.delete(key);
  return positions as ReviewPosition[];
}

/**
 * The review's own scan of a game, saved. A deep scan made before stays. A game that wasn't
 * analyzed yet is after this (D-430).
 */
export async function analyzeForReview(
  game: Game,
  onProgress: (p: ReviewProgress) => void,
  opts: ReviewOptions = {},
): Promise<GameReviewAnalysis> {
  const positions = await searchGame(game, { depth: REVIEW_DEPTH }, onProgress, opts);
  const deep = (await db.gameReviews.get(game.id))?.deep;
  const result: GameReviewAnalysis = {
    gameId: game.id,
    depth: REVIEW_DEPTH,
    positions,
    createdAt: Date.now(),
    history: true,
    ...(deep && { deep }),
  };
  await db.gameReviews.put(result);
  await count(game, result);
  return result;
}

/** The review is there either way, so a problem here must not hide it. */
async function count(game: Game, review: GameReviewAnalysis) {
  try {
    await countReview(game, review);
  } catch (err) {
    reportError(err, 'Counting a reviewed game');
  }
}

/** Counts saved reviews of games without an analysis (old-reviews.ts). */
export async function countSavedReviews(gameIds: readonly string[]): Promise<void> {
  for (const id of gameIds) {
    const game = await db.games.get(id);
    const review = game && (await savedReview(game));
    if (review) await count(game, review);
  }
}

/** The game's saved normal scan, if there is one the review can still use. */
async function savedReview(game: Game): Promise<GameReviewAnalysis | null> {
  const saved = await db.gameReviews.get(game.id);
  return saved && saved.depth === REVIEW_DEPTH && !outdated(saved, game) ? saved : null;
}

/**
 * The deep scan of a game (D-370), saved next to the review's normal scan. Started from the
 * games list (D-374) there may be no normal scan yet, so that one is made first: the review
 * compares the two. If the game was removed in the meantime there is no row to update, and
 * nothing is saved.
 */
export async function analyzeDeep(
  game: Game,
  onProgress: (p: ReviewProgress) => void,
  opts: ReviewOptions = {},
): Promise<void> {
  if (!(await savedReview(game)) && (await db.games.get(game.id)))
    await analyzeForReview(game, () => {}, opts);
  const positions = await searchGame(game, DEEP_SCAN, onProgress, opts);
  const deep: DeepScan = { depth: DEEP_SCAN.depth, positions, createdAt: Date.now() };
  await db.gameReviews.update(game.id, { deep });
}

/** For tests: forget unfinished reviews. */
export function forgetUnfinishedReviews() {
  unfinished.clear();
}

/** Made before the engine knew the earlier moves, in a game where they matter (D-274). */
const outdated = (saved: GameReviewAnalysis, game: Game) =>
  !saved.history && hasRepetition(pliesFromPgn(game.pgn).map((p) => positionKey(p.fenBefore)));

export type ReviewState =
  | { status: 'loading' }
  | { status: 'missing' }
  /** A game that ended before the first move. */
  | { status: 'empty' }
  | { status: 'analyzing'; game: Game; progress: ReviewProgress }
  | { status: 'failed'; message: string }
  | { status: 'ready'; game: Game; analysis: GameReviewAnalysis };

/** Loads a saved review analysis, or makes one while showing progress. */
export function useGameReview(gameId: string): ReviewState {
  const [state, setState] = useState<ReviewState>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      const game = await db.games.get(gameId);
      if (!game) return setState({ status: 'missing' });
      if (!pliesFromPgn(game.pgn).length) return setState({ status: 'empty' });
      const saved = await savedReview(game);
      if (saved) return setState({ status: 'ready', game, analysis: saved });
      const analysis = await analyzeForReview(
        game,
        (progress) =>
          !controller.signal.aborted && setState({ status: 'analyzing', game, progress }),
        { signal: controller.signal },
      );
      if (!controller.signal.aborted) setState({ status: 'ready', game, analysis });
    })().catch((err: unknown) => {
      if (controller.signal.aborted) return;
      reportError(err, 'Game review');
      setState({
        status: 'failed',
        message: err instanceof Error ? err.message : String(err),
      });
    });
    return () => controller.abort();
  }, [gameId]);
  return state;
}
