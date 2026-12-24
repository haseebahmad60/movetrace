import { Chess } from 'chess.js';
import {
  closeAnswer,
  goodAnswer,
  groupedByGame,
  isEmptyFilter,
  matchesFilter,
  openingFamily,
  markDejaVu,
  newReviewState,
  onePerPosition,
  sampleWeighted,
  puzzleFromMistake,
  review,
  shuffledOrder,
  sessionFilter,
  sessionLength,
  SESSIONS,
  attemptMoves,
  attemptXp,
  continueLine,
  explainWrongMove,
  sideToMove,
  winFor,
  countWaiting,
  mixReviewsAndNew,
  puzzleStage,
  puzzleThemes,
  puzzleScore,
  rate,
  migrateOldRating,
  onCurrentScale,
  pliesFromPgn,
  positionKey,
  startRating,
  stepBaseline,
  type FirstAttempt,
  type PuzzleTheme,
  type Rating,
  type FilterContext,
  type MistakeFilter,
  type SessionId,
  type Puzzle,
} from '@movetrace/core';
import { db, type StoredMistake } from './db';
import { loadDejaVu, mistakeKey } from './dejavu';
import { Engine } from './engine/engine';
import { REST_MS, skippedPuzzles } from './skips';
import { queueSync } from './sync';
import { scopedGames, scopedMistakes } from './scope';

export type PuzzleOrder = 'shuffled' | 'grouped';

/** What to keep away for now: skipped puzzles, and positions practiced within the last day. */
async function restingPuzzles(mistakes: StoredMistake[], now: number) {
  const [skipped, attempts] = await Promise.all([
    skippedPuzzles(now),
    db.attempts
      .where('attemptedAt')
      .above(now - REST_MS)
      .toArray(),
  ]);
  const ids = new Set(attempts.map((a) => a.puzzleId));
  const practiced = new Set(mistakes.filter((m) => ids.has(m.id)).map((m) => m.positionKey));
  return { skipped, practiced };
}

/** Facts the puzzle filters need, loaded once per queue. */
async function puzzleContext(waitForDejaVu: boolean, now: number) {
  // Deja vu needs every game replayed once, which can take a while the first time with
  // thousands of games. Puzzles don't wait for it: after half a second they load without
  // the deja vu boost, and the boost applies next time (decision D-035). A focus on deja
  // vu does need it, so that waits.
  const dejaVuReady = loadDejaVu();
  const [mistakes, reviews, games, dejaVu] = await Promise.all([
    scopedMistakes(),
    db.reviews.toArray(),
    scopedGames(),
    waitForDejaVu ? dejaVuReady : Promise.race([dejaVuReady, wait(500).then(() => null)]),
  ]);
  const resting = await restingPuzzles(mistakes, now);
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
  const timeClassOf = new Map(games.map((g) => [g.id, g.timeClass]));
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
      timeClassOf: (id) => timeClassOf.get(id) ?? null,
    };
  };
  const ratingOf = new Map(games.map((g) => [g.id, g.playerRating]));
  // Games without a rating use the player's usual rating, the same one their puzzle
  // rating starts from (D-058).
  const usual = startRating(recentRatings(games)).rating;
  return {
    usual,
    mistakes,
    ...resting,
    reviews: new Map(reviews.map((r) => [r.puzzleId, r])),
    isDejaVu,
    ctx,
    ratingOf,
  };
}

type PuzzleContext = Awaited<ReturnType<typeof puzzleContext>>;

/**
 * The mistakes a filter picks, one per position. An empty filter means the daily queue:
 * due or new. With a filter, what was practiced within the last day is left out, unless
 * nothing else is left (D-220).
 */
function choose(c: PuzzleContext, filter: MistakeFilter, now: number): StoredMistake[] {
  if (isEmptyFilter(filter))
    return onePerPosition(c.mistakes, c.reviews).filter((m) =>
      ['due', 'new'].includes(puzzleStage(c.reviews.get(m.id), now)),
    );
  const ctx = c.ctx(filter);
  const matching = onePerPosition(
    c.mistakes.filter((m) => matchesFilter(m, filter, ctx)),
    c.reviews,
  );
  const open = matching.filter((m) => !c.reviews.get(m.id)?.retired);
  const rested = open.filter((m) => !c.practiced.has(m.positionKey));
  return rested.length ? rested : open.length ? open : matching;
}

export interface QueueOptions {
  /** At most this many puzzles (a training session). */
  limit?: number;
  /** Most damaging first instead of the usual order (the blunder recovery session). */
  worstFirst?: boolean;
  /** The id of a puzzle to put in front, if it is waiting. */
  first?: string | null;
  now?: number;
}

/**
 * Puzzles to do now: new ones, with a review that is due in every third place (D-220).
 * Mistakes from repeated positions or structures are marked and weighted up (D-028).
 * With a filter (a weak spot, a tactic, a deja vu pattern, one game), only those puzzles,
 * due or not, so they can be practiced any time; those not due yet come last, the soonest
 * due first. Retired ones join only if nothing else matches (decision D-041).
 * A puzzle skipped within the last day goes to the very end.
 */
export async function loadPuzzleQueue(
  order: PuzzleOrder,
  filter: MistakeFilter = {},
  opts: QueueOptions = {},
): Promise<Puzzle[]> {
  const now = opts.now ?? Date.now();
  const c = await puzzleContext(!!filter.pattern || !!filter.dejaVu, now);
  const chosen = choose(c, filter, now);
  // Pick first on weight alone, then build only the picked puzzles: building one reads the
  // position with chess.js, which for 10,000 due mistakes took seconds (Phase D scale test).
  const all = markDejaVu(
    chosen.map((m) => ({
      id: m.id,
      gameId: m.gameId,
      ply: m.ply,
      weight: m.drop,
      dejaVu: false,
      m,
    })),
    c.isDejaVu,
  );
  const limit = opts.limit ?? SESSION_SIZE;
  const stage = (x: (typeof light)[number]) => puzzleStage(c.reviews.get(x.id), now);
  const skipped = all.filter((x) => c.skipped.has(x.id));
  const light = all.filter((x) => !c.skipped.has(x.id));
  const reviews = light.filter((x) => stage(x) === 'due');
  const fresh = light.filter((x) => stage(x) === 'new');
  // Tried before and not due yet, or retired: only extra practice, so they come last.
  const extra = light.filter((x) => ['early', 'retired'].includes(stage(x)));
  const build = (picked: typeof light) =>
    picked.map((x) => ({
      ...puzzleFromMistake(x.m, c.ratingOf.get(x.m.gameId) ?? null, c.usual),
      weight: x.weight,
      dejaVu: x.dejaVu,
      tried: c.reviews.has(x.id),
    }));
  if (opts.worstFirst) {
    const byWeight = (list: typeof light) => list.sort((a, b) => b.weight - a.weight);
    return build(
      [...byWeight([...reviews, ...fresh]), ...byWeight(extra), ...byWeight(skipped)].slice(
        0,
        limit,
      ),
    );
  }
  // A big backlog is cut to one session's worth: the most overdue reviews, and new
  // puzzles picked by weight, so serious mistakes come first. The rest wait for next time.
  const dueAt = (x: (typeof light)[number]) => c.reviews.get(x.id)!.dueAt;
  const overdue = reviews.sort((a, b) => dueAt(a) - dueAt(b)).slice(0, limit);
  const arrange = (list: typeof light) =>
    order === 'shuffled' ? shuffledOrder(list, Math.random) : groupedByGame(list);
  const first = arrange(overdue);
  const second = arrange(sampleWeighted(fresh, limit, Math.random));
  // Grouped order keeps each game's puzzles together, so it can't mix the two lists.
  const main = (
    order === 'shuffled' ? mixReviewsAndNew(first, second) : [...first, ...second]
  ).slice(0, limit);
  // Extra practice takes the ones next in line for a review, so it isn't the same few again.
  const soonest = extra.sort((a, b) => dueAt(a) - dueAt(b)).slice(0, limit - main.length);
  const picked = [...main, ...arrange(soonest), ...arrange(skipped)].slice(0, limit);
  const front = light.find((x) => x.id === opts.first);
  return build(front ? [front, ...picked.filter((x) => x !== front)].slice(0, limit) : picked);
}

/**
 * How many puzzles each training session has right now. `focus` is the filter of the
 * training priority (priority.ts), or null when there is none to make puzzles from.
 */
export async function sessionChoices(focus: MistakeFilter | null = null, now = Date.now()) {
  const c = await puzzleContext(true, now);
  const counts: Partial<Record<SessionId, number>> = {};
  for (const s of SESSIONS) {
    const filter = sessionFilter(s.id, focus);
    if (s.id !== 'daily' && !filter) {
      counts[s.id] = 0;
      continue;
    }
    const n = choose(c, filter ?? {}, now).length;
    counts[s.id] = s.id === 'daily' ? n : Math.min(n, sessionLength(s.id));
  }
  const daily = countWaiting(
    onePerPosition(c.mistakes, c.reviews).map((m) => m.id),
    c.reviews,
    now,
  );
  return { counts, daily };
}

/** Themes already worked out, by everything they depend on that can change. */
const themesOf = new Map<string, PuzzleTheme[]>();
/** The page gets a turn after this long, so counting never freezes it (D-193). */
const COUNT_SLICE_MS = 30;

/** How many open (not retired) puzzles each theme has, for the theme picker (D-055). */
export async function themeCounts(): Promise<Map<PuzzleTheme, number>> {
  const [all, saved] = await Promise.all([scopedMistakes(), db.reviews.toArray()]);
  const reviews = new Map(saved.map((r) => [r.puzzleId, r]));
  const mistakes = onePerPosition(all, reviews);
  const counts = new Map<PuzzleTheme, number>();
  let sliceStart = performance.now();
  for (const m of mistakes) {
    if (reviews.get(m.id)?.retired) continue;
    const key = [m.fenBefore, m.bestUci, m.winBefore, m.motifs, m.bestLine].join('|');
    let themes = themesOf.get(key);
    if (!themes) {
      themes = puzzleThemes(m);
      themesOf.set(key, themes);
      if (performance.now() - sliceStart > COUNT_SLICE_MS) {
        await wait(0);
        sliceStart = performance.now();
      }
    }
    for (const t of themes) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return counts;
}

/** The most puzzles loaded at once. Nobody solves 300 in a sitting. */
export const SESSION_SIZE = 300;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One engine kept for checking answers and playing replies. Created on first use. */
let engine: Engine | null = null;
/**
 * Deeper than the analysis (D-190). In a test with 437 moves, 41 of the 244 accepted at depth
 * 12 were weak according to a stronger engine, and 26 of 241 at depth 16. A check takes
 * about a quarter of a second instead of a twentieth.
 */
export const CHECK_DEPTH = 16;

/** For tests: check moves with a given engine (a fake worker) instead of Stockfish. */
export function setPuzzleEngine(e: Engine | null) {
  engine = e;
}

export function puzzleEngine(): Engine {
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
 * Is this move a correct answer at this step? The engine's best move always is, and so is
 * any checkmate. Any other move is checked with the engine: correct if it is nearly as good
 * (goodAnswer in core), measured against this step's own baseline, not the first
 * position's (D-057). A weaker move that still keeps the result, or loses little, is "close" (D-190, D-244).
 * The move played in the game is never correct and never close (D-083): two searches of the
 * same position can disagree, and a real mistake must not pass because of that.
 */
export async function judgeMove(step: LineStep, uci: string): Promise<Verdict> {
  if (uci === step.bestUci) return { correct: true };
  const chess = play(step.fen, uci);
  if (chess.isCheckmate()) return { correct: true };
  const mover = sideToMove(step.fen);
  const inGame = uci === step.mistakeUci;
  const { eval: moveEval, pv } = await puzzleEngine().analyze(chess.fen(), CHECK_DEPTH);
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
): Promise<{
  reply: string;
  next: LineStep;
} | null> {
  if (movesDone >= maxMoves) return null;
  const after = play(step.fen, played);
  if (after.isGameOver()) return null;
  const line = step.line?.[0] === played && step.line.length > 2 ? step.line.slice(2) : null;
  const reply = line
    ? step.line![1]!
    : (await puzzleEngine().analyze(after.fen(), CHECK_DEPTH)).bestUci;
  if (!reply) return null;
  const afterReply = play(after.fen(), reply);
  if (afterReply.isGameOver()) return null;
  const fen = afterReply.fen();
  const { bestUci, eval: ev } = await puzzleEngine().analyze(fen, CHECK_DEPTH);
  if (!bestUci) return null;
  const mover = afterReply.turn() === 'w' ? 'white' : 'black';
  const ply = step.ply + 2;
  if (line) {
    const next = { fen, ply, expectedWin: stepBaseline(ev, mover) };
    const stored = line[0] === bestUci ? null : await judgeMove({ ...next, bestUci }, line[0]!);
    const holds = !stored || stored.correct || stored.close;
    if (holds) return { reply, next: { ...next, bestUci: line[0]!, line } };
    return { reply, next: { ...next, bestUci } };
  }
  const go = continueLine(ev, mover, movesDone, maxMoves);
  if (!go) return null;
  return { reply, next: { fen, ply, bestUci, expectedWin: go.expectedWin } };
}

const RATING_KEY = 'puzzleRating';
/** How many recent games the starting rating looks at. */
const START_GAMES = 50;

function recentRatings(games: { playedAt: number; playerRating: number | null }[]) {
  return [...games]
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, START_GAMES)
    .map((g) => g.playerRating);
}

/** The player's usual rating, for puzzles from games without one (D-058). */
export async function startFromGames(): Promise<Rating> {
  const recent = await db.games.orderBy('playedAt').reverse().limit(START_GAMES).toArray();
  return startRating(recent.map((g) => g.playerRating));
}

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
 * 5. queue the attempt and the review for sync.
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
    return { review: next, early, xp, rating: after ? { before, after } : null };
  });
}
