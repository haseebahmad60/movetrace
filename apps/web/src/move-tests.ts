import {
  goesWrong,
  moveTestKey,
  winFor,
  type Color,
  type MoveTests,
  type Spot,
} from '@movetrace/core';
import { db } from './db';
import { DEFAULT_DEPTH } from './engine/settings';
import { Engine } from './engine/engine';
import { play } from './puzzles';

/*
 * Would your usual mistake have been a mistake here too? (D-241) Deja vu counts "played it
 * right" in a nearby position only when it would. The engine tries the usual move there once,
 * at the depth of the analysis, and the answer is kept in this browser.
 */

const KEY = 'moveTests';
/** The newest answers kept. One is about 100 bytes. */
const MAX_KEPT = 5_000;
/** Answers are saved after this many, so leaving the page loses little. */
const BATCH = 20;

export interface MoveTest {
  fen: string;
  uci: string;
  color: Color;
  /** Win chance before the move, from the game's analysis. */
  win: number;
}

export async function loadMoveTests(): Promise<MoveTests> {
  const saved = (await db.settings.get(KEY))?.value as Record<string, boolean> | undefined;
  return new Map(Object.entries(saved ?? {}));
}

/** The questions these spots still have, each once. */
export function openTests(spots: readonly Spot[]): MoveTest[] {
  const open = new Map<string, MoveTest>();
  for (const s of spots)
    for (const { test, win } of s.visits)
      if (test && win !== null) open.set(moveTestKey(test), { ...test, win, color: s.color });
  return [...open.values()];
}

/**
 * Asks the engine, one question after the other, and gives all answers known by then. Null
 * when `signal` was aborted first; what was answered until then is kept.
 */
export async function runMoveTests(
  todo: readonly MoveTest[],
  signal: AbortSignal,
  createEngine: () => Engine = () => new Engine(),
): Promise<MoveTests | null> {
  const engine = createEngine();
  const stop = () => engine.terminate();
  signal.addEventListener('abort', stop);
  try {
    for (let i = 0; i < todo.length; i += BATCH) {
      const found: [string, boolean][] = [];
      for (const t of todo.slice(i, i + BATCH))
        found.push([moveTestKey(t), await wasWrong(engine, t)]);
      await save(found);
    }
    return signal.aborted ? null : await loadMoveTests();
  } catch (err) {
    // Leaving the page terminates the engine, which rejects the running question.
    if (signal.aborted) return null;
    throw err;
  } finally {
    signal.removeEventListener('abort', stop);
    engine.terminate();
  }
}

async function wasWrong(engine: Engine, t: MoveTest): Promise<boolean> {
  let fen: string;
  try {
    fen = play(t.fen, t.uci).fen();
  } catch {
    // The usual move was not legal here (a check, a pin), so the mistake could not come back.
    return false;
  }
  const { eval: after } = await engine.analyze(fen, DEFAULT_DEPTH);
  return goesWrong(t.win, winFor(after, t.color));
}

/** A transaction, so two tabs can't overwrite each other's answers. */
function save(found: [string, boolean][]): Promise<void> {
  return db.transaction('rw', db.settings, async () => {
    const all = new Map([...(await loadMoveTests()), ...found].slice(-MAX_KEPT));
    await db.settings.put({ key: KEY, value: Object.fromEntries(all) });
  });
}
