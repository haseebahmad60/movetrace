import { Chess } from 'chess.js';
import {
  attemptMoves,
  attemptXp,
  closeAnswer,
  continueLine,
  explainWrongMove,
  goodAnswer,
  migrateOldRating,
  newReviewState,
  onCurrentScale,
  pliesFromPgn,
  positionKey,
  puzzleFromMistake,
  puzzleScore,
  rate,
  review,
  sideToMove,
  stepBaseline,
  winFor,
  type FirstAttempt,
  type Puzzle,
  type Rating,
} from '@movetrace/core';
import { db } from '../data/db';
import { checkPosition, thinkAhead, type Search } from './check-engine';
import { startFromGames } from './puzzle-queue';
import { queueResults, queueSync } from '../account/sync';

/*
 * Solving a puzzle: judging the moves with the engine, the opponent's answers, and saving
 * the result. Which puzzles to do is in puzzle-queue.ts.
 */

/** Plays a UCI move on a FEN and returns the chess.js game after it. */
export function play(fen: string, uci: string): Chess {
  const chess = new Chess(fen);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return chess;
}

/**
 * The opponent's move that led to a puzzle's position, so the board can play it first
 * and the player sees what just happened. Null when the game has no such move (the
 * puzzle starts on move one) or the PGN doesn't lead to the puzzle's position.
 */
export function openingMove(pgn: string, p: Puzzle): { fenBefore: string; uci: string } | null {
  if (p.ply < 1) return null;
  try {
    const prev = pliesFromPgn(pgn)[p.ply - 1];
    if (!prev || positionKey(prev.fenAfter) !== positionKey(p.fen)) return null;
    return { fenBefore: prev.fenBefore, uci: prev.uci };
  } catch {
    return null;
  }
}

/**
 * One step of a puzzle line: the position, its ply in the game,
 * the engine's best move there, and the baseline the player's move is judged against:
 * the mover's win chance with that best move, at this step (D-057).
 * `mistakeUci` is the move the player made in the game, on the first step only.
 */
export interface LineStep {
  mistakeUci?: string;
  /** The rule that made the game a draw after `mistakeUci` (D-274). */
  drawnBy?: Puzzle['drawnBy'];
  /** The engine's stored line from here on, while the player is still following it. */
  line?: string[];
  fen: string;
  ply: number;
  bestUci: string;
  expectedWin: number;
}

/** The first step of a puzzle: the mistake's position, judged against its winBefore. */
export function firstStep(p: Puzzle): LineStep {
  return {
    fen: p.fen,
    ply: p.ply,
    bestUci: p.solutionUci,
    expectedWin: p.bestWin,
    mistakeUci: p.playedUci,
    ...(p.drawnBy && { drawnBy: p.drawnBy }),
    line: p.line,
  };
}

/**
 * The verdict on one move: correct, or not, with the reasons in plain sentences. `close`
 * means it is no miss, but a clearly better move exists (D-190, D-244).
 */
export type Verdict =
  { correct: true } | { correct: false; close: boolean; inGame: boolean; why: string[] };

/**
 * A move that loses more than this at this depth is wrong, and the check ends there. In 531
 * judged moves no verdict changed, and a blunder is found with an eighth of the work (D-634).
 */
const CLEAR_DEPTH = 12;
const CLEAR_DROP = 30;

/**
 * Is this move a correct answer at this step? The engine's best move always is, and so is
 * any checkmate. Any other move is checked with the engine: correct if it is nearly as good
 * (goodAnswer in core), measured against this step's own baseline, not the first
 * position's (D-057). A weaker move that still keeps the result, or loses little, is "close" (D-190, D-244).
 * The move played in the game is never correct and never close (D-083): two searches of the
 * same position can disagree, and a real mistake must not pass because of that.
 */
export async function judgeMove(
  step: LineStep,
  uci: string,
  search: Search = checkPosition,
): Promise<Verdict> {
  if (uci === step.bestUci) return { correct: true };
  const chess = play(step.fen, uci);
  if (chess.isCheckmate()) return { correct: true };
  const mover = sideToMove(step.fen);
  const inGame = uci === step.mistakeUci;
  const { eval: moveEval, pv } = await search(
    chess.fen(),
    (soFar) =>
      soFar.depth >= CLEAR_DEPTH && step.expectedWin - winFor(soFar.eval, mover) > CLEAR_DROP,
  );
  if (!inGame && goodAnswer(mover, step.expectedWin, moveEval)) return { correct: true };
  const why = explainWrongMove({
    fen: step.fen,
    uci,
    line: pv,
    winBefore: step.expectedWin,
    winAfter: winFor(moveEval, mover),
    inGame,
    ...(step.drawnBy && { drawnBy: step.drawnBy }),
  });
  const close = !inGame && closeAnswer(mover, step.expectedWin, moveEval);
  return { correct: false, close, inGame, why };
}

/**
 * After a correct move that doesn't finish the puzzle: the opponent's reply, and the next
 * position to solve with its best move and baseline (the engine's eval there).
 *
 * While the player follows the engine's stored line, the reply and the next answer come
 * from that line, so the puzzle plays the idea it was built on, to its end (D-170). The
 * tail of a line is searched less deeply than its start, so when the engine now prefers
 * another move, the stored one must still keep the result; otherwise the engine's own move
 * is the answer and the stored line is dropped.
 * After any other good move the engine answers, and the puzzle can stop early (continueLine).
 *
 * `movesDone` counts the player's moves solved so far, including `played`; `maxMoves` is
 * the puzzle's length. Returns null when the puzzle is complete.
 */
export async function nextStep(
  step: LineStep,
  played: string,
  movesDone: number,
  maxMoves: number,
  {
    search = checkPosition,
    onReply,
  }: {
    search?: Search;
    /** Called at once when the reply is known before the next question is. */
    onReply?: (reply: string, fen: string) => void;
  } = {},
): Promise<{
  reply: string;
  next: LineStep;
} | null> {
  if (movesDone >= maxMoves) return null;
  const after = play(step.fen, played);
  if (after.isGameOver()) return null;
  const line = step.line?.[0] === played && step.line.length > 2 ? step.line.slice(2) : null;
  const reply = line ? step.line![1]! : (await search(after.fen())).bestUci;
  if (!reply) return null;
  const afterReply = play(after.fen(), reply);
  if (afterReply.isGameOver()) return null;
  const fen = afterReply.fen();
  if (line) onReply?.(reply, fen);
  const { bestUci, eval: ev } = await search(fen);
  if (!bestUci) return null;
  const mover = afterReply.turn() === 'w' ? 'white' : 'black';
  const ply = step.ply + 2;
  if (line) {
    const next = { fen, ply, expectedWin: stepBaseline(ev, mover) };
    const stored =
      line[0] === bestUci ? null : await judgeMove({ ...next, bestUci }, line[0]!, search);
    const holds = !stored || stored.correct || stored.close;
    if (holds) return { reply, next: { ...next, bestUci: line[0]!, line } };
    return { reply, next: { ...next, bestUci } };
  }
  const go = continueLine(ev, mover, movesDone, maxMoves);
  if (!go) return null;
  return { reply, next: { fen, ply, bestUci, expectedWin: go.expectedWin } };
}

/**
 * While the player thinks: the reply to the right move and the question after it, then what is
 * wrong with the move from the game, the most likely mistake (D-635). Returns how to end it.
 */
export const prepareStep = (step: LineStep, movesDone: number, maxMoves: number) =>
  thinkAhead(async (search) => {
    if (step.bestUci) await nextStep(step, step.bestUci, movesDone, maxMoves, { search });
    if (step.mistakeUci) await judgeMove(step, step.mistakeUci, search);
  });

const RATING_KEY = 'puzzleRating';
/**
 * The player's puzzle rating (D-058, D-075). Reads only, so it works inside useLiveQuery
 * and inside recordAttempt's transaction:
 * - a saved rating on the current scale is used as it is;
 * - nothing saved: the start from the player's recent game ratings (startRating);
 * - a rating saved before D-058 (it started at 1500): what migratePuzzleRating will save
 *   for it, so the page shows the migrated value even before it is saved.
 */
export async function loadPuzzleRating(now = Date.now()): Promise<Rating> {
  const saved = (await db.settings.get(RATING_KEY))?.value as Rating | undefined;
  if (saved && onCurrentScale(saved)) return saved;
  const start = await startFromGames();
  if (!saved) return start;
  return migrateOldRating(saved, start, await firstAttempts(start), now);
}

/**
 * Moves a rating saved before D-058 to the current scale and saves it, once (D-075).
 * Run when the app starts, before each attempt is saved, and after a backup import. Once
 * saved, the rating carries `migration`, so later runs and reloads change nothing, even
 * when new games change the start a fresh migration would use.
 * Call inside a transaction on settings, attempts, mistakes and games, or alone.
 * Returns true if it saved a migrated rating.
 */
export async function migratePuzzleRating(now = Date.now()): Promise<boolean> {
  const run = async () => {
    const saved = (await db.settings.get(RATING_KEY))?.value as Rating | undefined;
    if (!saved || onCurrentScale(saved)) return false;
    await db.settings.put({ key: RATING_KEY, value: await loadPuzzleRating(now) });
    return true;
  };
  // Inside a caller's transaction on these tables, Dexie runs this as part of it.
  return db.transaction('rw', [db.settings, db.attempts, db.mistakes, db.games], run);
}

/**
 * Each puzzle's first attempt, in time order, with its difficulty on today's scale: the
 * difficulty the attempt recorded (D-074), else today's estimate from its mistake, else
 * null when the mistake is gone. Old attempts recorded no hint or retry: counted as clean.
 */
async function firstAttempts(start: Rating): Promise<FirstAttempt[]> {
  const attempts = await db.attempts.orderBy('attemptedAt').toArray();
  const first = new Map<string, (typeof attempts)[number]>();
  for (const a of attempts) if (!first.has(a.puzzleId)) first.set(a.puzzleId, a);
  const list = [...first.values()];
  const mistakes = await db.mistakes.bulkGet(list.map((a) => a.puzzleId));
  const games = await db.games.bulkGet(mistakes.map((m) => m?.gameId ?? ''));
  return list.map((a, k) => {
    const m = mistakes[k];
    const puzzleRating =
      a.puzzleRating ??
      (m ? puzzleFromMistake(m, games[k]?.playerRating ?? null, start.rating).rating : null);
    return { solved: a.solved, usedHelp: a.usedHelp, puzzleRating };
  });
}

/**
 * Saves one attempt (D-059). Everything happens in one IndexedDB transaction:
 * 1. read how many attempts this puzzle already has (is this the first?),
 * 2. store the attempt, with the moves the player completed,
 * 3. update the review schedule,
 * 4. update the puzzle rating (first attempts only, like Lichess),
 * 5. queue the attempt, the review and the rating for sync.
 * Either all of it is saved or none of it. IndexedDB runs read-write transactions on the
 * same tables one after another, also across tabs, so two tabs finishing the same puzzle
 * at once can't both count as the first attempt.
 *
 * `usedHelp` means a hint or the second try. Such a solve still counts as solved, but the
 * review schedule treats it as a miss, so the puzzle comes back soon (D-055).
 * `movesDone` is how many of the player's moves were correct.
 * Returns the review state, whether this was extra practice before its date, the XP, and the rating before and after (null if unrated).
 */
export async function recordAttempt(
  puzzle: Puzzle,
  solved: boolean,
  secondsTaken: number,
  usedHelp = false,
  movesDone = solved ? 1 : 0,
) {
  const now = Date.now();
  const tables = [db.attempts, db.reviews, db.settings, db.syncQueue, db.games, db.mistakes];
  return db.transaction('rw', tables, async () => {
    // An old-scale rating is moved to the current scale before this attempt counts (D-075).
    await migratePuzzleRating(now);
    const earlier = await db.attempts.where('puzzleId').equals(puzzle.id).count();
    // The puzzle as it is now goes into the attempt, so its XP and rating history
    // survive a reanalysis that changes or removes the mistake (D-074).
    const attempt = {
      puzzleId: puzzle.id,
      solved,
      secondsTaken,
      attemptedAt: now,
      moves: movesDone,
      kind: puzzle.kind,
      length: puzzle.moves,
      usedHelp,
      puzzleRating: Math.round(puzzle.rating),
    };
    const current = (await db.reviews.get(puzzle.id)) ?? newReviewState(puzzle.id, now);
    const next = review(current, solved && !usedHelp, now);
    const before = await loadPuzzleRating();
    const after = earlier === 0 ? rate(before, puzzle.rating, puzzleScore(solved, usedHelp)) : null;
    const xp = attemptXp(
      solved,
      {
        kind: puzzle.kind,
        moves: attemptMoves(attempt, { kind: puzzle.kind, moves: puzzle.moves }),
      },
      earlier === 0,
    );

    await db.attempts.add(attempt);
    // Extra practice before the review date leaves the schedule alone (D-082). Saving it
    // again would only give it a newer time, and it could then beat another device's.
    const early = next === current;
    if (!early) await db.reviews.put(next);
    if (after) await db.settings.put({ key: RATING_KEY, value: after });
    await queueSync('attempt', attempt);
    if (!early) await queueSync('review', next);
    if (after) await queueResults({ ratings: { puzzles: after } });
    return { review: next, early, xp, rating: after ? { before, after } : null };
  });
}
