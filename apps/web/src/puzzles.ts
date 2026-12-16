import { Chess } from 'chess.js';
import {
  groupedByGame,
  keepsResult,
  markDejaVu,
  newReviewState,
  puzzleFromMistake,
  review,
  shuffledOrder,
  type Puzzle,
} from '@movetrace/core';
import { db } from './db';
import { xpFor } from './progress';
import { loadDejaVu, mistakeKey, type PatternKind } from './dejavu';
import { Engine } from './engine/engine';
import { queueSync } from './sync';

export type PuzzleOrder = 'shuffled' | 'grouped';

/** Practice only the puzzles from one deja vu pattern (set from the Deja vu page). */
export interface PuzzleFocus {
  kind: PatternKind;
  /** The pattern's "color|key". */
  key: string;
}

/**
 * Puzzles to do now: never seen, or due for review and not retired.
 * Mistakes from repeated positions or structures are marked and weighted up (D-028).
 * With a focus, only that pattern's puzzles, due or not, so it can be practiced any time.
 */
export async function loadPuzzleQueue(
  order: PuzzleOrder,
  focus: PuzzleFocus | null = null,
  now = Date.now(),
): Promise<Puzzle[]> {
  const [mistakes, reviews, dejaVu] = await Promise.all([
    db.mistakes.toArray(),
    db.reviews.toArray(),
    loadDejaVu(),
  ]);
  const byId = new Map(reviews.map((r) => [r.puzzleId, r]));
  const repeated = new Set([...dejaVu.positions, ...dejaVu.structures].map((p) => p.key));
  const keysOf = new Map(
    mistakes.map((m) => [
      m.id,
      [mistakeKey(m, 'positions', dejaVu.colorOf), mistakeKey(m, 'structures', dejaVu.colorOf)],
    ]),
  );

  const chosen = focus
    ? mistakes.filter((m) => mistakeKey(m, focus.kind, dejaVu.colorOf) === focus.key)
    : mistakes.filter((m) => {
        const r = byId.get(m.id);
        return !r || (!r.retired && r.dueAt <= now);
      });
  const ready = markDejaVu(chosen.map(puzzleFromMistake), (id) =>
    (keysOf.get(id) ?? []).some((k) => k !== null && repeated.has(k)),
  );
  return order === 'shuffled' ? shuffledOrder(ready, Math.random) : groupedByGame(ready);
}

/** One engine kept for checking answers and playing replies. Created on first use. */
let engine: Engine | null = null;
const CHECK_DEPTH = 12;

function puzzleEngine(): Engine {
  engine ??= new Engine();
  return engine;
}

/** Plays a UCI move on a FEN and returns the chess.js game after it. */
export function play(fen: string, uci: string): Chess {
  const chess = new Chess(fen);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return chess;
}

/**
 * One step of a puzzle line: the position, whose move it is (as a ply, for keepsResult),
 * and the engine's best move there.
 */
export interface LineStep {
  fen: string;
  ply: number;
  bestUci: string;
}

/**
 * Is this move a correct answer at this step? The engine's best move always is. Any other
 * move is checked with the engine: correct if it keeps the result (see keepsResult in core),
 * measured against the puzzle's starting win chance.
 */
export async function isCorrect(puzzle: Puzzle, step: LineStep, uci: string): Promise<boolean> {
  if (uci === step.bestUci) return true;
  const chess = play(step.fen, uci);
  if (chess.isCheckmate()) return true;
  const { eval: moveEval } = await puzzleEngine().analyze(chess.fen(), CHECK_DEPTH);
  return keepsResult(step.ply, puzzle.bestWin, moveEval);
}

/**
 * After a correct move that doesn't finish the puzzle: the engine plays the opponent's
 * best reply, then finds the player's best move in the new position.
 * Returns null when the game is over (or the engine has no move), which ends the puzzle.
 */
export async function nextStep(
  step: LineStep,
  played: string,
): Promise<{
  reply: string;
  next: LineStep;
} | null> {
  const after = play(step.fen, played);
  if (after.isGameOver()) return null;
  const { bestUci: reply } = await puzzleEngine().analyze(after.fen(), CHECK_DEPTH);
  if (!reply) return null;
  const afterReply = play(after.fen(), reply);
  if (afterReply.isGameOver()) return null;
  const { bestUci } = await puzzleEngine().analyze(afterReply.fen(), CHECK_DEPTH);
  if (!bestUci) return null;
  return { reply, next: { fen: afterReply.fen(), ply: step.ply + 2, bestUci } };
}

/**
 * Saves the attempt, updates the review schedule, and queues both for sync.
 * Returns the new review state and the XP the attempt earned.
 */
export async function recordAttempt(puzzle: Puzzle, solved: boolean, secondsTaken: number) {
  const now = Date.now();
  const xp = await xpFor(puzzle.id, solved);
  const attempt = { puzzleId: puzzle.id, solved, secondsTaken, attemptedAt: now };
  const current = (await db.reviews.get(puzzle.id)) ?? newReviewState(puzzle.id, now);
  const next = review(current, solved, now);

  await db.transaction('rw', db.attempts, db.reviews, db.syncQueue, async () => {
    await db.attempts.add(attempt);
    await db.reviews.put(next);
    await queueSync('attempt', attempt);
    await queueSync('review', next);
  });
  return { review: next, xp };
}
