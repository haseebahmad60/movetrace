import {
  clockReport,
  clocksBefore,
  mainDepth,
  playChanges,
  RANGES,
  readClocks,
  windowFor,
  type ClockReport,
  type Motif,
  type PlayChanges,
  type TimeClass,
} from '@movetrace/core';
import { db } from '../data/db';
import { fillKeyCache } from '../dejavu/dejavu';
import { loadGameFacts } from './facts';
import { scopedGames, scopedMistakes } from '../data/scope';

/*
 * Data for the clock report (D-066) and for what changed in your play (D-391). Both use
 * analyzed games only, so every mistake and every move counted comes from the same set of
 * games.
 */

async function analyzedGames() {
  const [ids, games] = await Promise.all([db.analyses.toCollection().primaryKeys(), scopedGames()]);
  const analyzed = new Set(ids);
  return games.filter((g) => analyzed.has(g.id));
}

export async function loadClockReport(): Promise<ClockReport & { analyzed: number }> {
  const [games, mistakes] = await Promise.all([analyzedGames(), scopedMistakes()]);
  const report = clockReport(
    games.map((g) => {
      // The time each move began with (D-271). Per-ply readings, so a missing comment can't shift later moves (D-072).
      const r = readClocks(g.pgn);
      return {
        id: g.id,
        timeClass: g.timeClass,
        color: g.color,
        clocks: r.byPly.length ? clocksBefore(r.byPly, g.timeControl) : [],
        firstMover: r.firstMover,
        clockProblem: r.problem,
      };
    }),
    mistakes,
  );
  return { ...report, analyzed: games.length };
}

/** What changed in one time control, for every range the page offers. */
export interface ClassChanges {
  /** Games that can be compared: analyzed at the same depth, with readable moves. */
  games: number;
  byWindow: PlayChanges[];
}

/** What changed in your play, for all time controls and ranges, so a click needs no wait. */
export async function loadPlayChanges(): Promise<Partial<Record<TimeClass, ClassChanges>>> {
  // The facts need the position keys of every game.
  await fillKeyCache();
  const [facts, mistakes] = await Promise.all([loadGameFacts(), scopedMistakes()]);
  const motifs = new Map<string, Motif[]>();
  for (const m of mistakes) {
    const list = motifs.get(m.gameId);
    if (list) list.push(...m.motifs);
    else motifs.set(m.gameId, [...m.motifs]);
  }
  const motifsOf = (gameId: string) => motifs.get(gameId) ?? [];

  const out: Partial<Record<TimeClass, ClassChanges>> = {};
  for (const timeClass of new Set(facts.games.map((g) => g.timeClass))) {
    const all = facts.games.filter((g) => g.timeClass === timeClass);
    const depth = mainDepth(all);
    const games = all.filter((g) => g.depth === depth);
    const windows = new Set([...RANGES, null].map((range) => windowFor(games.length, range)));
    out[timeClass] = {
      games: games.length,
      byWindow: [...windows].map((window) => playChanges(games, motifsOf, window)),
    };
  }
  return out;
}
