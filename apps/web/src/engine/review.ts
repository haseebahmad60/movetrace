import { useEffect, useState } from 'react';
import { pliesFromPgn, type Game, type ReviewPosition } from '@movetrace/core';
import { db, type GameReviewAnalysis } from '../db';
import { DEFAULT_DEPTH } from './analyze';
import { Engine, type WorkerFactory } from './engine';
import { engineCores } from './run';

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
}

export async function analyzeForReview(
  game: Game,
  onProgress: (p: ReviewProgress) => void,
  opts: { engines?: number; createWorker?: WorkerFactory; signal?: AbortSignal } = {},
): Promise<GameReviewAnalysis> {
  const plies = pliesFromPgn(game.pgn);
  const fens = plies.length ? [...plies.map((p) => p.fenBefore), plies.at(-1)!.fenAfter] : [];
  const positions: ReviewPosition[] = new Array(fens.length);
  const count = Math.max(1, Math.min(opts.engines ?? (await engineCores()), fens.length));
  const engines = Array.from(
    { length: count },
    () => new Engine({ multiPv: 2, createWorker: opts.createWorker }),
  );
  let next = 0;
  let done = 0;
  onProgress({ done, total: fens.length });

  try {
    await Promise.all(
      engines.map(async (engine) => {
        while (next < fens.length) {
          if (opts.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
          const i = next++;
          const r = await engine.analyze(fens[i]!, REVIEW_DEPTH);
          positions[i] = {
            eval: r.eval,
            bestUci: r.bestUci,
            pv: r.pv,
            second: r.second ?? null,
          };
          done++;
          onProgress({ done, total: fens.length });
        }
      }),
    );
  } finally {
    for (const e of engines) e.terminate();
  }

  const result: GameReviewAnalysis = {
    gameId: game.id,
    depth: REVIEW_DEPTH,
    positions,
    createdAt: Date.now(),
  };
  await db.gameReviews.put(result);
  return result;
}

export type ReviewState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'analyzing'; progress: ReviewProgress }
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
      if (!pliesFromPgn(game.pgn).length)
        return setState({ status: 'failed', message: 'This game has no moves to review.' });
      const saved = await db.gameReviews.get(gameId);
      if (saved && saved.depth === REVIEW_DEPTH)
        return setState({ status: 'ready', game, analysis: saved });
      const analysis = await analyzeForReview(
        game,
        (progress) => !controller.signal.aborted && setState({ status: 'analyzing', progress }),
        { signal: controller.signal },
      );
      if (!controller.signal.aborted) setState({ status: 'ready', game, analysis });
    })().catch((err: unknown) => {
      if (controller.signal.aborted) return;
      console.error(err);
      setState({
        status: 'failed',
        message: err instanceof Error ? err.message : String(err),
      });
    });
    return () => controller.abort();
  }, [gameId]);
  return state;
}
