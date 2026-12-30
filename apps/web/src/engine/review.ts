import { useEffect, useState } from 'react';
import {
  BRILLIANT_GAP,
  drawAtEnd,
  gapToSecond,
  hasRepetition,
  needsSecond,
  pliesFromPgn,
  positionHistories,
  positionKey,
  QUICK_DEPTH,
  scanGame,
  type Game,
  type GamePly,
  type PositionAnalysis,
  type PositionHistory,
  type ReviewPosition,
  type RuleDraw,
} from '@movetrace/core';
import { db, type DeepScan, type GameAnalysis, type SavedReview } from '../data/db';
import { reportError } from '../errors';
import { mistakesOf, saveAnalysis } from './analyze';
import { Engine, type EngineOptions, type WorkerFactory } from './engine';
import { workTime } from './work-clock';
import { goodMovesFor } from './good-moves';
import { openPool, type EnginePool } from './pool';
import { engineCores } from './run';
import { DEEP_SCAN, DEFAULT_DEPTH } from './settings';

/**
 * The game review (decisions D-052, D-551). It shows the game's own analysis, the one behind
 * the Games list, the mistakes and the puzzles, so a move has the same numbers everywhere. A
 * game without a usable analysis is analyzed first, by all allowed engines together, and is
 * analyzed for the rest of the app too. Then the engine looks for the second-best move, only
 * where the played move could be brilliant or great.
 *
 * The review opens when this is done, so nothing waits on the engine while you step through.
 */
export interface GameReviewAnalysis {
  gameId: string;
  depth: number;
  positions: ReviewPosition[];
  /** The deep scan, if you asked for one (D-370). It never feeds the stats or the puzzles. */
  deep?: DeepScan;
}

export interface ReviewProgress {
  /**
   * first: a look at every position. closer: a deeper look around the moves that mattered.
   * seconds: your best moves against the second-best ones.
   */
  step: 'first' | 'closer' | 'seconds';
  done: number;
  total: number;
  /** How many times an engine crashed or hung and was replaced (D-064). */
  restarts: number;
}

/**
 * Answers for a game whose scan did not finish, kept for this page session, by position and
 * depth. "Try again" then only asks for what is missing (D-064).
 */
const unfinished = new Map<string, Map<string, unknown>>();

interface ReviewOptions {
  engines?: number;
  createWorker?: WorkerFactory;
  signal?: AbortSignal;
  moveTimeoutMs?: number;
}

/** What a scan needs to know about a game. */
function readGame(game: Game) {
  const plies = pliesFromPgn(game.pgn);
  return {
    plies,
    fens: plies.length ? [...plies.map((p) => p.fenBefore), plies.at(-1)!.fenAfter] : [],
    histories: positionHistories(plies),
    // A draw by the rules needs no engine, and the engine would not see it (D-274).
    draw: drawAtEnd(plies),
  };
}

/** Runs `work` with a pool of engines, and stops them whatever happens. */
async function withEngines<T>(
  opts: ReviewOptions & Pick<EngineOptions, 'multiPv'>,
  onProgress: (p: ReviewProgress) => void,
  work: (
    pool: EnginePool,
    /** Counts one more job of this step, and says when it is done. */
    track: <R>(step: ReviewProgress['step'], job: Promise<R>) => Promise<R>,
  ) => Promise<T>,
): Promise<T> {
  let p: ReviewProgress = { step: 'first', done: 0, total: 0, restarts: 0 };
  const set = (change: Partial<ReviewProgress>) => onProgress((p = { ...p, ...change }));
  const pool = openPool(
    () =>
      new Engine({
        multiPv: opts.multiPv,
        createWorker: opts.createWorker,
        moveTimeoutMs: opts.moveTimeoutMs,
      }),
    Math.max(1, opts.engines ?? (await engineCores())),
    { signal: opts.signal, onRestart: () => set({ restarts: p.restarts + 1 }) },
  );
  try {
    return await work(pool, async (step, job) => {
      if (step === p.step) set({ total: p.total + 1 });
      else set({ step, done: 0, total: 1 });
      const answer = await job;
      if (step === p.step) set({ done: p.done + 1 });
      return answer;
    });
  } finally {
    pool.close();
  }
}

/** Answers from a try that didn't finish are used again, and new ones are kept. */
function remembering(key: string) {
  const known = unfinished.get(key) ?? new Map<string, unknown>();
  unfinished.set(key, known);
  return {
    ask: async <T>(what: string, find: () => Promise<T>): Promise<T> => {
      if (known.has(what)) return known.get(what) as T;
      const answer = await find();
      known.set(what, answer);
      return answer;
    },
    forget: () => unfinished.delete(key),
  };
}

const DRAWN_END = (draw: RuleDraw): PositionAnalysis => ({
  eval: { cp: 0 },
  bestUci: null,
  pv: [],
  draw,
});

/** The game's analysis, when the review can use it as it is. */
function usable(a: GameAnalysis | undefined, plies: GamePly[]): a is GameAnalysis {
  return (
    !!a &&
    a.depth === DEFAULT_DEPTH &&
    a.positions.length === plies.length + 1 &&
    // Analyses from before Dec 16 have no lines to explain a mistake with.
    a.positions.every((p) => p.pv || !p.bestUci) &&
    // Made before the engine knew the earlier moves, in a game where they matter (D-274).
    (!!a.history || !hasRepetition(plies.map((p) => positionKey(p.fenBefore))))
  );
}

/**
 * Everything the review shows. Only what isn't saved yet is searched: for a game that was
 * analyzed that is a second or two, and nothing at all the next time.
 */
export async function loadReview(
  game: Game,
  onProgress: (p: ReviewProgress) => void,
  opts: ReviewOptions = {},
): Promise<GameReviewAnalysis> {
  const read = readGame(game);
  const { plies } = read;
  const [found, row] = await Promise.all([db.analyses.get(game.id), db.gameReviews.get(game.id)]);
  const deep = row?.deep && { deep: row.deep };
  let analysis = usable(found, plies) ? found : null;
  if (analysis && row?.seconds && row.analyzedAt === analysis.analyzedAt)
    return result(game, analysis, row.seconds, deep);

  return withEngines(opts, onProgress, async (pool, track) => {
    const memory = remembering(`${game.id}@${DEFAULT_DEPTH}`);
    analysis ??= await scan(game, read, found ?? null, memory.ask, pool, track);
    const { positions, analyzedAt } = analysis;
    const seconds = await Promise.all(
      positions.map((before, i) => {
        const p = plies[i];
        if (!p || !needsSecond(p, before, plies[i - 1])) return null;
        const look = () => pool.run((e) => secondBest(e, p.fenBefore, before, read.histories[i]));
        return track('seconds', memory.ask(`${analyzedAt}:${i}`, look));
      }),
    );
    memory.forget();
    await db.transaction('rw', db.games, db.gameReviews, async () => {
      // Not for a game that was removed meanwhile.
      if (!(await db.games.get(game.id))) return;
      // Read again: a deep scan may have finished since.
      const deep = (await db.gameReviews.get(game.id))?.deep;
      await db.gameReviews.put({ gameId: game.id, analyzedAt, seconds, ...(deep && { deep }) });
    });
    return result(game, analysis, seconds, deep);
  });
}

const result = (
  game: Game,
  { depth, positions }: GameAnalysis,
  seconds: NonNullable<SavedReview['seconds']>,
  deep: { deep: DeepScan } | undefined,
): GameReviewAnalysis => ({
  gameId: game.id,
  depth,
  positions: positions.map((p, i) => ({ ...p, second: seconds[i] ?? null })),
  ...deep,
});

type Read = ReturnType<typeof readGame>;
type Ask = ReturnType<typeof remembering>['ask'];
type Track = Parameters<Parameters<typeof withEngines>[2]>[1];

/** Analyzes the game like the run over many games does, with several engines at once. */
async function scan(
  game: Game,
  { plies, fens, histories, draw }: Read,
  instead: GameAnalysis | null,
  ask: Ask,
  pool: EnginePool,
  track: Track,
): Promise<GameAnalysis> {
  const start = workTime();
  const seen = new Set<number>();
  const positions = await scanGame<PositionAnalysis>(
    plies,
    DEFAULT_DEPTH,
    async (i, depth) => {
      if (draw && i === plies.length) return DRAWN_END(draw);
      const step = seen.has(i) ? 'closer' : 'first';
      seen.add(i);
      const look = () => pool.run((e) => e.analyze(fens[i]!, depth, undefined, histories[i]));
      return track(step, ask(`${i}@${depth}`, look));
    },
    { parallel: true },
  );
  const mistakes = await mistakesOf(game, plies, positions, (m) =>
    track(
      'closer',
      ask(`good:${m.ply}`, () => pool.run((e) => goodMovesFor(e, m, histories[m.ply]))),
    ),
  );
  const ms = Math.round(workTime() - start);
  try {
    const saved = await saveAnalysis(game, plies, { positions, mistakes, ms }, instead);
    if (saved) return saved;
    // An analysis of all games got there first: then its numbers are the ones everywhere.
    const other = await db.analyses.get(game.id);
    if (usable(other, plies)) return other;
  } catch (err) {
    // The review is there either way, so a full disk must not hide it.
    reportError(err, 'Saving a reviewed game');
  }
  return { gameId: game.id, depth: DEFAULT_DEPTH, positions, ms, analyzedAt: 0, history: true };
}

/** A gap this much smaller than the smallest that counts is not worth a deeper look. */
const SECOND_MARGIN = 5;

/**
 * The best other move, when it is so much worse that the played one may be brilliant or great.
 * A quick look finds out that most are not.
 */
async function secondBest(
  engine: Engine,
  fen: string,
  best: PositionAnalysis,
  history?: PositionHistory,
): Promise<NonNullable<ReviewPosition['second']> | null> {
  for (const depth of [QUICK_DEPTH, DEFAULT_DEPTH]) {
    const lines = await engine.lines(fen, depth, 2, history);
    const second = lines.find((l) => l.uci !== best.bestUci);
    if (!second || gapToSecond(fen, best.eval, second.eval) < BRILLIANT_GAP - SECOND_MARGIN)
      return null;
    if (depth === DEFAULT_DEPTH) return second;
  }
  return null;
}

/**
 * The deep scan of a game (D-370), saved next to what the review has. Started from the games
 * list (D-374) there may be no review yet, so that one is made first: the review compares the
 * two. If the game was removed in the meantime there is no row to update, and nothing is saved.
 */
export async function analyzeDeep(
  game: Game,
  onProgress: (p: ReviewProgress) => void,
  opts: ReviewOptions = {},
): Promise<void> {
  if (await db.games.get(game.id)) await loadReview(game, () => {}, opts);
  const { plies, fens, histories, draw } = readGame(game);
  const { depth, nodes, moveTimeoutMs } = DEEP_SCAN;
  const memory = remembering(`${game.id}@${depth}`);
  const positions = await withEngines(
    { moveTimeoutMs, ...opts, multiPv: 2 },
    onProgress,
    (pool, track) =>
      Promise.all(
        fens.map((fen, i): Promise<ReviewPosition> => {
          if (draw && i === plies.length) return Promise.resolve(DRAWN_END(draw));
          const look = async () => {
            const r = await pool.run((e) => e.analyze(fen, depth, undefined, histories[i], nodes));
            return { ...r, second: r.second ?? null };
          };
          return track('first', memory.ask(String(i), look));
        }),
      ),
  );
  memory.forget();
  const deep: DeepScan = { depth, positions, createdAt: Date.now() };
  await db.gameReviews.update(game.id, { deep });
}

/** For tests: forget unfinished reviews. */
export function forgetUnfinishedReviews() {
  unfinished.clear();
}

export type ReviewState =
  | { status: 'loading' }
  | { status: 'missing' }
  /** A game that ended before the first move. */
  | { status: 'empty' }
  | { status: 'analyzing'; game: Game; progress: ReviewProgress }
  | { status: 'failed'; message: string }
  | { status: 'ready'; game: Game; analysis: GameReviewAnalysis };

/** Loads what the review shows, with progress while something has to be searched first. */
export function useGameReview(gameId: string): ReviewState {
  const [state, setState] = useState<ReviewState>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      const game = await db.games.get(gameId);
      if (!game) return setState({ status: 'missing' });
      if (!pliesFromPgn(game.pgn).length) return setState({ status: 'empty' });
      const analysis = await loadReview(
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
