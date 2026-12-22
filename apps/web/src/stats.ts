import {
  conversion,
  countPhaseMoves,
  countWaiting,
  gameAccuracy,
  mistakeInsights,
  openingFamily,
  openingVariation,
  OPENING_PLIES,
  pgnSans,
  moveCount,
  type Conversion,
  type GameStat,
  type Game,
  PHASES,
  type PhaseMoves,
  type Insight,
  type Waiting,
} from '@movetrace/core';
import { db } from './db';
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

export interface Overview {
  games: number;
  analyzed: number;
  pending: Game[];
  /** Average of the analyzed games' accuracies. */
  accuracy: number | null;
  /** Points per game: a win is 1, a draw 0.5. Over all imported games. */
  scorePct: number | null;
  blundersPerGame: number | null;
  mistakesTotal: number;
  /** Reviews that are due, and puzzles never tried (D-081). */
  waiting: Waiting;
  /** Analyzed games where you were winning at some point, and how many you won. */
  conversion: Conversion;
  insights: Insight[];
  rows: GameRow[];
}

/**
 * The player's moves per phase over the chosen account's analyzed games, for the weak
 * spots (D-085). Reads the position keys the analysis saved. A game whose keys are missing
 * (just restored from a backup) is left out, and so are its mistakes.
 */
export async function loadPhaseMoves(): Promise<PhaseMoves> {
  const [games, analyzed, keys] = await Promise.all([
    scopedGames(),
    db.analyses.toCollection().primaryKeys(),
    db.gameKeys.toArray(),
  ]);
  const done = new Set<string>(analyzed);
  const keysOf = new Map(keys.map((k) => [k.gameId, k.keys]));
  const gameIds = new Set<string>();
  const moves: PhaseMoves['moves'] = { opening: 0, middlegame: 0, endgame: 0 };
  for (const g of games) {
    const list = keysOf.get(g.id);
    if (!done.has(g.id) || !list?.length) continue;
    gameIds.add(g.id);
    const n = countPhaseMoves(list, g.color);
    for (const p of PHASES) moves[p] += n[p];
  }
  return { gameIds, moves };
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/**
 * Everything the Overview and Games pages show at the top, computed from the browser
 * database. Accuracy is computed from the stored engine evals each time (it takes a few
 * milliseconds for hundreds of games), so it never goes stale.
 */
export async function loadOverview(now = Date.now()): Promise<Overview> {
  const [games, analyses, mistakes, reviews, phaseMoves] = await Promise.all([
    scopedGamesNewestFirst(),
    db.analyses.toArray(),
    scopedMistakes(),
    db.reviews.toArray(),
    loadPhaseMoves(),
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
      accuracy: a ? gameAccuracy(a.positions, game.color) : null,
      ...(counts.get(game.id) ?? { blunders: 0, mistakes: 0 }),
      moves: moveCount(game.pgn),
      opening: openingFamily(game.pgn),
    };
  });
  const done = rows.filter((r) => r.accuracy !== null);
  const points = games.map((g) => (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0));
  const reviewed = new Map(reviews.map((r) => [r.puzzleId, r]));
  const waiting = countWaiting(
    mistakes.map((m) => m.id),
    reviewed,
    now,
  );

  const scoreAvg = avg(points);
  const accAvg = avg(done.map((r) => r.accuracy!));
  return {
    games: games.length,
    analyzed: done.length,
    pending: games.filter((g) => !analysisOf.has(g.id)),
    accuracy: accAvg === null ? null : Math.round(accAvg * 10) / 10,
    scorePct: scoreAvg === null ? null : Math.round(scoreAvg * 100),
    blundersPerGame: done.length
      ? Math.round((done.reduce((s, r) => s + r.blunders, 0) / done.length) * 10) / 10
      : null,
    mistakesTotal: mistakes.length,
    waiting,
    conversion: conversion(
      games.flatMap((g) => {
        const a = analysisOf.get(g.id);
        return a ? [{ positions: a.positions, color: g.color, result: g.result }] : [];
      }),
    ),
    insights: mistakeInsights(mistakes, phaseMoves),
    rows,
  };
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
      accuracy: a ? gameAccuracy(a.positions, g.color) : null,
      depth: a ? a.depth : null,
      blunders: ms.filter((m) => m.kind === 'blunder').length,
      errors: ms.length,
      motifs: ms.flatMap((m) => m.motifs),
      opening: openingFamily(g.pgn),
      variation: openingVariation(g.pgn),
      sans: pgnSans(g.pgn).slice(0, OPENING_PLIES),
      playerRating: g.playerRating,
      opponentRating: g.opponentRating,
      firstErrorPly: a && ms.length ? Math.min(...ms.map((m) => m.ply)) : null,
    };
  });
}
