import { useEffect } from 'react';
import { Engine, type EngineResult } from '../engine/engine';

/*
 * The engine that checks the player's moves (D-635, learn note 131). It keeps what it found,
 * and while the player thinks it searches the positions that probably come next.
 */

/** One engine kept for checking answers and playing replies. Created on first use. */
let engine: Engine | null = null;
/**
 * Deeper than the analysis (D-190). In a test with 437 moves, 41 of the 244 accepted at depth
 * 12 were weak according to a stronger engine, and 26 of 241 at depth 16. A check takes
 * about a quarter of a second instead of a twentieth.
 */
export const CHECK_DEPTH = 16;
/** The end of a search that explodes. It changed one verdict of 531 (D-634). */
const CHECK_NODES = 400_000;

/** For tests: check moves with a given engine (a fake worker) instead of Stockfish. */
export function setPuzzleEngine(e: Engine | null) {
  engine = e;
  ahead = null;
  known.clear();
}

export function puzzleEngine(): Engine {
  // A crashed or hung engine is replaced on the next move instead of failing every puzzle.
  if (!engine || engine.dead) engine = new Engine({ worksFor: 'player' });
  return engine;
}

/** The newest answers, by position. A puzzle needs a handful. */
const known = new Map<string, EngineResult>();
const MAX_KNOWN = 50;

function remember(fen: string, result: EngineResult) {
  known.set(fen, result);
  if (known.size > MAX_KNOWN) known.delete(known.keys().next().value!);
}

/** Gives the engine's answer about a position. */
export type Search = (
  fen: string,
  /** Asked at every depth: is this enough? Then the search ends early. */
  enough?: (soFar: EngineResult & { depth: number }) => boolean,
) => Promise<EngineResult>;

/** Searches the player waits for. */
let waiting = 0;
/** The search for a position that may come. `result` is null when it was stopped or failed. */
interface Ahead {
  fen: string;
  stopped: boolean;
  /** The position did come, and the player waits for this search now. */
  wanted: boolean;
  result: Promise<EngineResult | null>;
}
let ahead: Ahead | null = null;

function stopAhead() {
  if (!ahead || ahead.wanted) return;
  ahead.stopped = true;
  ahead = null;
  engine?.stop();
}

/** Searches a position the player waits for. */
export const checkPosition: Search = async (fen, enough) => {
  const before = known.get(fen);
  if (before) return before;
  waiting++;
  try {
    if (ahead?.fen === fen) {
      ahead.wanted = true;
      const result = await ahead.result;
      if (result) return result;
    }
    stopAhead();
    const e = puzzleEngine();
    let early = false;
    const look = (soFar: EngineResult & { depth: number }) => {
      if (early || !enough!(soFar)) return;
      early = true;
      e.stop();
    };
    const result = await e.analyze(fen, CHECK_DEPTH, enough && look, undefined, CHECK_NODES);
    if (!early) remember(fen, result);
    return result;
  } finally {
    waiting--;
  }
};

/** Searches a position that may come. Gives up as soon as the player waits for another one. */
const searchAhead: Search = async (fen) => {
  const before = known.get(fen);
  if (before) return before;
  stopAhead();
  if (waiting || ahead) throw new Error('The player waits for something else');
  const e = puzzleEngine();
  const job: Ahead = { fen, stopped: false, wanted: false, result: Promise.resolve(null) };
  const search = async () => {
    try {
      // A search can only be stopped once it runs.
      await e.whenReady();
      if (job.stopped) return null;
      const result = await e.analyze(fen, CHECK_DEPTH, undefined, undefined, CHECK_NODES);
      if (job.stopped) return null;
      remember(fen, result);
      return result;
    } catch {
      // The real question starts a new engine and says what is wrong.
      return null;
    } finally {
      if (ahead === job) ahead = null;
    }
  };
  ahead = job;
  job.result = search();
  const found = await job.result;
  if (!found) throw new Error('Stopped');
  return found;
};

/**
 * Runs `think` with a search for positions that may come. Its answers wait in `known`, so the
 * same questions are answered at once when the player moves. Returns how to end it.
 */
export function thinkAhead(think: (search: Search) => Promise<unknown>): () => void {
  let over = false;
  think((fen) => (over ? Promise.reject(new Error('Over')) : searchAhead(fen))).catch(
    // Nobody asked for this, so nobody misses it.
    () => undefined,
  );
  return () => {
    over = true;
  };
}

/** Leaving the board: nothing more comes. */
export const useStopAhead = () => useEffect(() => stopAhead, []);
