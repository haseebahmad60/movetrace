import { Chess } from 'chess.js';
import {
  groupedByGame,
  keepsResult,
  newReviewState,
  puzzleFromMistake,
  review,
  shuffledOrder,
  type Puzzle,
} from '@movetrace/core';
import { db } from './db';
import { Engine } from './engine/engine';
import { queueSync } from './sync';

export type PuzzleOrder = 'shuffled' | 'grouped';

/** Puzzles to do now: never seen, or due for review and not retired. */
export async function loadPuzzleQueue(order: PuzzleOrder, now = Date.now()): Promise<Puzzle[]> {
  const [mistakes, reviews] = await Promise.all([db.mistakes.toArray(), db.reviews.toArray()]);
  const byId = new Map(reviews.map((r) => [r.puzzleId, r]));
  const ready = mistakes.map(puzzleFromMistake).filter((p) => {
    const r = byId.get(p.id);
    return !r || (!r.retired && r.dueAt <= now);
  });
  return order === 'shuffled' ? shuffledOrder(ready, Math.random) : groupedByGame(ready);
}

/** One engine kept for checking alternative answers. Created on first use. */
let checker: Engine | null = null;
const CHECK_DEPTH = 12;

/**
 * Is this move a correct answer? The solution always is. Any other move is checked with
 * the engine: correct if it keeps the result (see keepsResult in core).
 */
export async function isCorrect(puzzle: Puzzle, uci: string): Promise<boolean> {
  if (uci === puzzle.solutionUci) return true;
  const analysis = await db.analyses.get(puzzle.gameId);
  const bestEval = analysis?.positions[puzzle.ply]?.eval;
  if (!bestEval) return false;

  const chess = new Chess(puzzle.fen);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (chess.isCheckmate()) return true;

  checker ??= new Engine();
  const { eval: moveEval } = await checker.analyze(chess.fen(), CHECK_DEPTH);
  return keepsResult(puzzle.ply, bestEval, moveEval);
}

/** Saves the attempt, updates the review schedule, and queues both for sync. */
export async function recordAttempt(puzzle: Puzzle, solved: boolean, secondsTaken: number) {
  const now = Date.now();
  const attempt = { puzzleId: puzzle.id, solved, secondsTaken, attemptedAt: now };
  const current = (await db.reviews.get(puzzle.id)) ?? newReviewState(puzzle.id, now);
  const next = review(current, solved, now);

  await db.transaction('rw', db.attempts, db.reviews, db.syncQueue, async () => {
    await db.attempts.add(attempt);
    await db.reviews.put(next);
    await queueSync('attempt', attempt);
    await queueSync('review', next);
  });
  return next;
}
