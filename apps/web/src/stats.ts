import {
  conversion,
  countWaiting,
  onePerPosition,
  firstMoverOf,
  hasRepetition,
  gameAccuracy,
  openingFamily,
  openingVariation,
  puzzleStage,
  moveCount,
  type Conversion,
  type GameStat,
  type Game,
  type ReviewState,
  type Waiting,
} from '@movetrace/core';
import { db, type StoredMistake } from './db';
import { skippedPuzzles } from './skips';
import { scopedGames, scopedGamesNewestFirst, scopedMistakes } from './scope';

export interface GameRow {
  game: Game;
  /** Null when the game isn't analyzed yet. */
  accuracy: number | null;
  blunders: number;
  mistakes: number;
  /** Full moves in the game (D-056). */
  moves: number;
  /** The opening family, like "Sicilian Defense", when Chess.com names it. */
  opening: string | null;
}

/** What the home page needs to say what to do next. Quick, because no analysis is read. */
export interface HomeStart {
  games: number;
  analyzed: number;
  pending: Game[];
  /** Points per game: a win is 1, a draw 0.5. Over all imported games. */
  scorePct: number | null;
  /** Reviews that are due, and puzzles never tried (D-081). */
  waiting: Waiting;
  /** The puzzle to start with: the most expensive new one, else the most overdue review. */
  next: StoredMistake | null;
  /** The game that puzzle is from. */
  nextGame: Game | null;
}

/** The numbers that come from the engine's scores. */
export interface HomeNumbers {
  /** Average of the analyzed games' accuracies. */
  accuracy: number | null;
  blundersPerGame: number | null;
  /** Analyzed games where you were winning at some point, and how many you won. */
  conversion: Conversion;
}

export interface Overview extends HomeStart, HomeNumbers {
  mistakesTotal: number;
  rows: GameRow[];
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/**
 * Analyzed games that come back to a position, from before the engine knew the earlier moves
 * (D-274). A new analysis can change their mistakes; in all other games it would not.
 */
export async function gamesToRecheck(): Promise<Game[]> {
  const ids: string[] = [];
  await db.gameKeys.each((k) => {
    if (hasRepetition(k.keys)) ids.push(k.gameId);
  });
  const analyses = await db.analyses.bulkGet(ids);
  const old = new Set(analyses.flatMap((a) => (a && !a.history ? [a.gameId] : [])));
  return (await scopedGamesNewestFirst()).filter((g) => old.has(g.id));
}

async function homeStart(
  games: Game[],
  analyzed: ReadonlySet<string>,
  mistakes: StoredMistake[],
  now: number,
): Promise<HomeStart> {
  const reviewed = new Map((await db.reviews.toArray()).map((r) => [r.puzzleId, r]));
  const puzzles = onePerPosition(mistakes, reviewed);
  const scoreAvg = avg(games.map((g) => (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0)));
  const next = nextPuzzle(puzzles, reviewed, await skippedPuzzles(now), now);
  const pending = games.filter((g) => !analyzed.has(g.id));
  return {
    games: games.length,
    // Also a game without moves, which has no accuracy.
    analyzed: games.length - pending.length,
    pending,
    scorePct: scoreAvg === null ? null : Math.round(scoreAvg * 100),
    waiting: countWaiting(
      puzzles.map((m) => m.id),
      reviewed,
      now,
    ),
    next,
    nextGame: games.find((g) => g.id === next?.gameId) ?? null,
  };
}

/**
 * The top of the home page. An analysis is the biggest thing in the database, so this only
 * asks which games have one (D-320).
 */
export async function loadHomeStart(now = Date.now()): Promise<HomeStart> {
  const [games, analyzed, mistakes] = await Promise.all([
    scopedGamesNewestFirst(),
    db.analyses.toCollection().primaryKeys(),
    scopedMistakes(),
  ]);
  return homeStart(games, new Set(analyzed), mistakes, now);
}

/** The average of the games' accuracies, with one decimal. Null when none is analyzed. */
export function averageAccuracy(rows: readonly GameRow[]): number | null {
  const mean = avg(rows.flatMap((r) => r.accuracy ?? []));
  return mean === null ? null : Math.round(mean * 10) / 10;
}

/**
 * Everything the Games page shows, computed from the browser database. Accuracy is computed
 * from the stored engine evals each time, so it never goes stale.
 */
export async function loadOverview(now = Date.now()): Promise<Overview> {
  const [games, analyses, mistakes] = await Promise.all([
    scopedGamesNewestFirst(),
    db.analyses.toArray(),
    scopedMistakes(),
  ]);
  const analysisOf = new Map(analyses.map((a) => [a.gameId, a]));
  const counts = new Map<string, { blunders: number; mistakes: number }>();
  for (const m of mistakes) {
    const c = counts.get(m.gameId) ?? { blunders: 0, mistakes: 0 };
    if (m.kind === 'blunder') c.blunders++;
    else c.mistakes++;
    counts.set(m.gameId, c);
  }

  const rows: GameRow[] = games.map((game) => {
    const a = analysisOf.get(game.id);
    return {
      game,
      accuracy: a ? gameAccuracy(a.positions, game.color, firstMoverOf(game.pgn)) : null,
      ...(counts.get(game.id) ?? { blunders: 0, mistakes: 0 }),
      moves: moveCount(game.pgn),
      opening: openingFamily(game.pgn),
    };
  });
  const done = rows.filter((r) => r.accuracy !== null);
  return {
    ...(await homeStart(games, new Set(analysisOf.keys()), mistakes, now)),
    accuracy: averageAccuracy(rows),
    blundersPerGame: done.length
      ? Math.round((done.reduce((s, r) => s + r.blunders, 0) / done.length) * 10) / 10
      : null,
    mistakesTotal: mistakes.length,
    conversion: conversion(
      games.flatMap((g) => {
        const a = analysisOf.get(g.id);
        return a
          ? [
              {
                positions: a.positions,
                color: g.color,
                result: g.result,
                first: firstMoverOf(g.pgn),
              },
            ]
          : [];
      }),
    ),
    rows,
  };
}

/**
 * The puzzle on the home page: the most expensive new one, else the most overdue review
 * (D-220). One skipped today only when nothing else waits.
 */
export function nextPuzzle(
  puzzles: StoredMistake[],
  reviews: ReadonlyMap<string, ReviewState>,
  skipped: ReadonlySet<string>,
  now: number,
): StoredMistake | null {
  const stage = (m: StoredMistake) => puzzleStage(reviews.get(m.id), now);
  const waiting = puzzles.filter((m) => ['due', 'new'].includes(stage(m)));
  const unskipped = waiting.filter((m) => !skipped.has(m.id));
  const from = unskipped.length ? unskipped : waiting;
  const fresh = from.filter((m) => stage(m) === 'new');
  if (fresh.length) return fresh.reduce((a, b) => (b.drop > a.drop ? b : a));
  const dueAt = (m: StoredMistake) => reviews.get(m.id)!.dueAt;
  return from.length ? from.reduce((a, b) => (dueAt(b) < dueAt(a) ? b : a)) : null;
}

/**
 * Every game reduced to what the trend and opening reports need (decisions D-042, D-043).
 * Accuracy and depth are null for games that aren't analyzed yet.
 */
export async function loadGameStats(): Promise<GameStat[]> {
  const [games, analyses, mistakes] = await Promise.all([
    scopedGames(),
    db.analyses.toArray(),
    scopedMistakes(),
  ]);
  const analysisOf = new Map(analyses.map((a) => [a.gameId, a]));
  const mistakesOf = new Map<string, typeof mistakes>();
  for (const m of mistakes) mistakesOf.set(m.gameId, [...(mistakesOf.get(m.gameId) ?? []), m]);
  return games.map((g) => {
    const a = analysisOf.get(g.id);
    const ms = mistakesOf.get(g.id) ?? [];
    return {
      id: g.id,
      playedAt: g.playedAt,
      timeClass: g.timeClass,
      color: g.color,
      result: g.result,
      accuracy: a ? gameAccuracy(a.positions, g.color, firstMoverOf(g.pgn)) : null,
      depth: a ? a.depth : null,
      blunders: ms.filter((m) => m.kind === 'blunder').length,
      errors: ms.length,
      motifs: ms.flatMap((m) => m.motifs),
      opening: openingFamily(g.pgn),
      variation: openingVariation(g.pgn),
      playerRating: g.playerRating,
      opponentRating: g.opponentRating,
      firstErrorPly: a && ms.length ? Math.min(...ms.map((m) => m.ply)) : null,
    };
  });
}
