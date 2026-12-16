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
  mistakeInsights,
  sessionFilter,
  SESSION_LENGTH,
  SESSIONS,
  type FilterContext,
  type MistakeFilter,
  type SessionId,
  type Puzzle,
} from '@movetrace/core';
import { db, type StoredMistake } from './db';
import { xpFor } from './progress';
import { loadDejaVu, mistakeKey } from './dejavu';
import { Engine } from './engine/engine';
import { queueSync } from './sync';

export type PuzzleOrder = 'shuffled' | 'grouped';

/** Facts the puzzle filters need, loaded once per queue. */
async function puzzleContext(waitForDejaVu: boolean) {
  // Deja vu needs every game replayed once, which can take a while the first time with
  // thousands of games. Puzzles don't wait for it: after half a second they load without
  // the deja vu boost, and the boost applies next time (decision D-035). A focus on deja
  // vu does need it, so that waits.
  const dejaVuReady = loadDejaVu();
  const [mistakes, reviews, games, dejaVu] = await Promise.all([
    db.mistakes.toArray(),
    db.reviews.toArray(),
    db.games.toArray(),
    waitForDejaVu ? dejaVuReady : Promise.race([dejaVuReady, wait(500).then(() => null)]),
  ]);
  const analyzed = new Set(await db.analyses.toCollection().primaryKeys());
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
  const isDejaVu = (id: string) =>
    (keysOf.get(id) ?? []).some((k) => k !== null && repeated.has(k));
  // The opening filter needs each game's opening, read from its PGN; done only when asked.
  let openingOf: Map<string, string | null> | null = null;
  // "Your last N games" means your last N analyzed games: the others have no mistakes yet.
  const byDate = games.filter((g) => analyzed.has(g.id)).sort((a, b) => b.playedAt - a.playedAt);
  const ctx = (filter: MistakeFilter): FilterContext => {
    if (filter.opening && !openingOf)
      openingOf = new Map(games.map((g) => [g.id, openingFamily(g.pgn)]));
    return {
      openingOf: (id) => openingOf?.get(id) ?? null,
      patternKeyOf: (m, kind) => mistakeKey(m, kind, colorOf),
      recentGameIds: new Set(byDate.slice(0, filter.recent ?? 0).map((g) => g.id)),
      isDejaVu: (m) => isDejaVu(`${m.gameId}:${m.ply}`),
    };
  };
  return { mistakes, reviews: new Map(reviews.map((r) => [r.puzzleId, r])), isDejaVu, ctx };
}

type PuzzleContext = Awaited<ReturnType<typeof puzzleContext>>;

/** The mistakes a filter picks. An empty filter means the due queue. */
function choose(c: PuzzleContext, filter: MistakeFilter, now: number): StoredMistake[] {
  if (isEmptyFilter(filter))
    return c.mistakes.filter((m) => {
      const r = c.reviews.get(m.id);
      return !r || (!r.retired && r.dueAt <= now);
    });
  const ctx = c.ctx(filter);
  const matching = c.mistakes.filter((m) => matchesFilter(m, filter, ctx));
  const open = matching.filter((m) => !c.reviews.get(m.id)?.retired);
  return open.length ? open : matching;
}

export interface QueueOptions {
  /** At most this many puzzles (a training session). */
  limit?: number;
  /** Most damaging first instead of the usual order (the blunder recovery session). */
  worstFirst?: boolean;
  now?: number;
}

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
  opts: QueueOptions = {},
): Promise<Puzzle[]> {
  const c = await puzzleContext(!!filter.pattern || !!filter.dejaVu);
  const chosen = choose(c, filter, opts.now ?? Date.now());
  const ready = markDejaVu(chosen.map(puzzleFromMistake), c.isDejaVu);
  if (opts.worstFirst) return ready.sort((a, b) => b.weight - a.weight).slice(0, opts.limit);
  // A big backlog (thousands of due puzzles) is cut to one session's worth, picked by
  // weight, so serious mistakes still come first. The rest stay due for next time.
  const session = sampleWeighted(ready, opts.limit ?? SESSION_SIZE, Math.random);
  return order === 'shuffled' ? shuffledOrder(session, Math.random) : groupedByGame(session);
}

/**
 * How many puzzles each training session has right now, and the tactic the "Tactical
 * weakness" session would drill (the top tactic in your weak spots).
 */
export async function sessionChoices(now = Date.now()) {
  const c = await puzzleContext(true);
  const top = mistakeInsights(c.mistakes).find((i) => i.filter.motif)?.filter.motif ?? null;
  const counts: Partial<Record<SessionId, number>> = {};
  for (const s of SESSIONS) {
    const filter = sessionFilter(s.id, top);
    if (s.id !== 'daily' && !filter) {
      counts[s.id] = 0;
      continue;
    }
    const n = choose(c, filter ?? {}, now).length;
    counts[s.id] = s.id === 'daily' ? n : Math.min(n, SESSION_LENGTH);
  }
  return { counts, topMotif: top };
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
