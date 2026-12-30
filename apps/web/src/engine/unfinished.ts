import type { Game } from '@movetrace/core';
import { db } from '../data/db';

/**
 * The analysis that runs, written down so it can go on after the page was closed (D-611). A
 * phone throws away a page that waits in the background, and then the run in memory is gone.
 */
interface Unfinished {
  ids: string[];
  startedAt: number;
  /** How many games were left at the last resume, and how often in a row it was that many. */
  left?: number;
  stuck?: number;
}

const KEY = 'movetrace:unfinishedAnalysis';
/** A game that takes the whole page down must not do so at every visit. */
const MAX_STUCK = 2;

function write(run: Unfinished) {
  try {
    localStorage.setItem(KEY, JSON.stringify(run));
  } catch {
    // Private mode or storage full: then the player presses Analyze again.
  }
}

function read(): Unfinished | null {
  try {
    const run = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Unfinished | null;
    return run && Array.isArray(run.ids) && typeof run.startedAt === 'number' ? run : null;
  } catch {
    return null;
  }
}

/** Returns what to call when the run ends, also when the player stops it. */
export function rememberRun(games: Game[]): () => void {
  const ids = games.map((g) => g.id);
  const last = read();
  // A resumed run stays the same run, so that its failed resumes are counted.
  const resumed = last?.left === ids.length && ids.every((id) => last.ids.includes(id));
  const run = resumed ? last : { ids, startedAt: Date.now() };
  if (!resumed) write(run);
  return () => {
    // Another tab may have started its own run meanwhile.
    if (read()?.startedAt !== run.startedAt) return;
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Nothing was written then either.
    }
  };
}

/** The games of a run that was cut off, without those it finished. */
export async function unfinishedGames(): Promise<Game[]> {
  const run = read();
  if (!run) return [];
  const [games, analyses] = await Promise.all([
    db.games.bulkGet(run.ids),
    db.analyses.bulkGet(run.ids),
  ]);
  const open = games.filter(
    (g, i): g is Game => !!g && !((analyses[i]?.analyzedAt ?? 0) >= run.startedAt),
  );
  const stuck = run.left === open.length ? (run.stuck ?? 0) + 1 : 0;
  if (!open.length || stuck >= MAX_STUCK) {
    localStorage.removeItem(KEY);
    return [];
  }
  write({ ...run, left: open.length, stuck });
  return open;
}
