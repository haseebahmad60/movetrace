import { Chess } from 'chess.js';
import {
  groupedByGame,
  isEmptyFilter,
  keepsResult,
  matchesFilter,
  openingFamily,
  markDejaVu,
  newReviewState,
  sampleWeighted,
  puzzleFromMistake,
  review,
  shuffledOrder,
  type Mistake,
  type MistakeFilter,
  type Puzzle,
} from '@movetrace/core';
import { db } from './db';
import { xpFor } from './progress';
import { loadDejaVu, mistakeKey } from './dejavu';
import { Engine } from './engine/engine';
import { queueSync } from './sync';

export type PuzzleOrder = 'shuffled' | 'grouped';

/**
 * Puzzles to do now: never seen, or due for review and not retired.
 * Mistakes from repeated positions or structures are marked and weighted up (D-028).
 * With a filter (a weak spot, a tactic, a deja vu pattern, one game), only those puzzles,
 * due or not, so they can be practiced any time. Retired ones join only if nothing else
 * matches (decision D-041).
 */
export async function loadPuzzleQueue(
  order: PuzzleOrder,
  filter: MistakeFilter = {},
  now = Date.now(),
): Promise<Puzzle[]> {
  const focus = !isEmptyFilter(filter);
  // Deja vu needs every game replayed once, which can take a while the first time with
  // thousands of games. Puzzles don't wait for it: after half a second they load without
  // the deja vu boost, and the boost applies next time (decision D-035). A focus on one
  // pattern does need it, so that waits.
  const dejaVuReady = loadDejaVu();
  const [mistakes, reviews, dejaVu] = await Promise.all([
    db.mistakes.toArray(),
    db.reviews.toArray(),
    filter.pattern ? dejaVuReady : Promise.race([dejaVuReady, wait(500).then(() => null)]),
  ]);
  // The opening filter needs each game's opening, read from its PGN.
  const openingOf = new Map<string, string | null>();
  if (filter.opening)
    for (const g of await db.games.toArray()) openingOf.set(g.id, openingFamily(g.pgn));
  const byId = new Map(reviews.map((r) => [r.puzzleId, r]));
  const colorOf = dejaVu?.colorOf ?? new Map();
  const repeated = new Set(
    dejaVu ? [...dejaVu.positions, ...dejaVu.structures].map((p) => p.key) : [],
  );
  const keysOf = new Map(
    mistakes.map((m) => [
      m.id,
      [mistakeKey(m, 'positions', colorOf), mistakeKey(m, 'structures', colorOf)],
    ]),
  );

  const ctx = {
    openingOf: (id: string) => openingOf.get(id) ?? null,
    patternKeyOf: (m: Mistake, kind: 'positions' | 'structures') => mistakeKey(m, kind, colorOf),
  };
  let chosen = focus
    ? mistakes.filter((m) => matchesFilter(m, filter, ctx) && !byId.get(m.id)?.retired)
    : mistakes.filter((m) => {
        const r = byId.get(m.id);
        return !r || (!r.retired && r.dueAt <= now);
      });
  if (focus && !chosen.length) chosen = mistakes.filter((m) => matchesFilter(m, filter, ctx));
  const ready = markDejaVu(chosen.map(puzzleFromMistake), (id) =>
    (keysOf.get(id) ?? []).some((k) => k !== null && repeated.has(k)),
  );
  // A big backlog (thousands of due puzzles) is cut to one session's worth, picked by
  // weight, so serious mistakes still come first. The rest stay due for next time.
  const session = sampleWeighted(ready, SESSION_SIZE, Math.random);
  return order === 'shuffled' ? shuffledOrder(session, Math.random) : groupedByGame(session);
}

/** The most puzzles loaded at once. Nobody solves 300 in a sitting. */
export const SESSION_SIZE = 300;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One engine kept for checking answers and playing replies. Created on first use. */
let engine: Engine | null = null;
const CHECK_DEPTH = 12;

function puzzleEngine(): Engine {
  // A crashed or hung engine is replaced on the next move instead of failing every puzzle.
  if (!engine || engine.dead) engine = new Engine();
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
