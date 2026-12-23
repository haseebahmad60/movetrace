import {
  clockReport,
  clocksBefore,
  readClocks,
  recurringWeaknesses,
  type ClockReport,
  type Recurrence,
} from '@movetrace/core';
import { db } from './db';
import { scopedGames, scopedMistakes } from './scope';

/*
 * Data for the clock report (D-066) and the "are old weaknesses coming back?" card
 * (D-067). Both use analyzed games only, so every mistake and every move counted
 * comes from the same set of games.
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

export async function loadRecurring(): Promise<Recurrence> {
  const [games, mistakes, attempts] = await Promise.all([
    analyzedGames(),
    scopedMistakes(),
    db.attempts.toArray(),
  ]);
  return recurringWeaknesses(games, mistakes, attempts);
}
