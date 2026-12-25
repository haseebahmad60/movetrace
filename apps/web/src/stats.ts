import {
  countWaiting,
  onePerPosition,
  firstMoverOf,
  freshness,
  hasRepetition,
  gameAccuracy,
  openingFamily,
  openingVariation,
  puzzleStage,
  slippedWin,
  moveCount,
  type Conversion,
  type GameStat,
  type Game,
  type ReviewState,
  type Waiting,
} from '@movetrace/core';
import { db, type StoredMistake } from './db';
import { skippedPuzzles } from './skips';
import { gameForToday, type SlippedGame } from './slipped-wins';
import { scopedGames, scopedGamesNewestFirst, scopedMistakes } from './scope';

export interface GameRow {
  game: Game;
  /** Null when the game isn't analyzed yet. */
  accuracy: number | null;
  /** The opponent's accuracy in the same game: how hard the game was says a lot (D-510). */
  opponentAccuracy: number | null;
  blunders: number;
  mistakes: number;
  /** The player had a winning position at some point. */
  wasWinning: boolean;
  /** The move that let the win slip. Null when nothing slipped: never winning, or won. */
  slipPly: number | null;
  /** Full moves in the game (D-056). */
  moves: number;
  /** The opening family, like "Sicilian Defense", when Chess.com names it. */
  opening: string | null;
}

/** What the home page needs to say what to do next. Quick, because it reads few analyses. */
export interface HomeStart {
  games: number;
  analyzed: number;
  pending: Game[];
  /** Points per game: a win is 1, a draw 0.5. Over all imported games. */
  scorePct: number | null;
  /** Reviews that are due, and puzzles never tried (D-081). */
  waiting: Waiting;
  /** The puzzle to start with: an expensive new one, else the most overdue review. */
  next: StoredMistake | null;
  /** The game that puzzle is from. */
  nextGame: Game | null;
  /** Today's game to win back, until one is done (D-525). */
  slipped: SlippedGame | null;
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
  const fade = freshness(
    mistakes,
    games.map((g) => g.id),
  );
  const next = nextPuzzle(puzzles, reviewed, await skippedPuzzles(now), now, fade);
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
    slipped: await gameForToday(games, analyzed, now),
  };
}

/**
 * The top of the home page. An analysis is the biggest thing in the database, so this only
 * asks which games have one (D-320), and reads a few to find a win that slipped.
 */
export async function loadHomeStart(now = Date.now()): Promise<HomeStart> {
  const [games, analyzed, mistakes] = await Promise.all([
    scopedGamesNewestFirst(),
    db.analyses.toCollection().primaryKeys(),
    scopedMistakes(),
  ]);
  return homeStart(games, new Set(analyzed), mistakes, now);
}

/** What a list of games adds up to (D-510). The engine's numbers count analyzed games only. */
export interface ListStats {
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** Points per game in percent: a win is 1, a draw 0.5. */
  scorePct: number | null;
  analyzed: number;
  accuracy: number | null;
  opponentAccuracy: number | null;
  blundersPerGame: number | null;
  /** Analyzed games without a blunder. */
  clean: number;
  conversion: Conversion;
}

const oneDecimal = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);

export function listStats(rows: readonly GameRow[]): ListStats {
  const n = (result: string) => rows.filter((r) => r.game.result === result).length;
  const [wins, draws, losses] = [n('win'), n('draw'), n('loss')];
  const done = rows.filter((r) => r.accuracy !== null);
  const winning = rows.filter((r) => r.wasWinning);
  return {
    games: rows.length,
    wins,
    draws,
    losses,
    scorePct: rows.length ? Math.round(((wins + draws / 2) / rows.length) * 100) : null,
    analyzed: done.length,
    accuracy: oneDecimal(avg(done.map((r) => r.accuracy!))),
    opponentAccuracy: oneDecimal(avg(done.flatMap((r) => r.opponentAccuracy ?? []))),
    blundersPerGame: oneDecimal(avg(done.map((r) => r.blunders))),
    clean: done.filter((r) => !r.blunders).length,
    conversion: {
      winning: winning.length,
      won: winning.filter((r) => r.game.result === 'win').length,
    },
  };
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
    const first = firstMoverOf(game.pgn);
    const other = game.color === 'white' ? 'black' : 'white';
    const slipped = a ? slippedWin(a.positions, game.color, first) : null;
    return {
      game,
      accuracy: a ? gameAccuracy(a.positions, game.color, first) : null,
      opponentAccuracy: a ? gameAccuracy(a.positions, other, first) : null,
      wasWinning: slipped !== null,
      slipPly: game.result === 'win' || !slipped ? null : slipped.slip,
      ...(counts.get(game.id) ?? { blunders: 0, mistakes: 0 }),
      moves: moveCount(game.pgn),
      opening: openingFamily(game.pgn),
    };
  });
  const { accuracy, blundersPerGame, conversion } = listStats(rows);
  return {
    ...(await homeStart(games, new Set(analysisOf.keys()), mistakes, now)),
    accuracy,
    blundersPerGame,
    conversion,
    mistakesTotal: mistakes.length,
    rows,
  };
}

/**
 * The puzzle on the home page: the new one that weighs most, by what it cost and how fresh it
 * is (D-526), else the most overdue review (D-220). One skipped today only when nothing else
 * waits.
 */
export function nextPuzzle(
  puzzles: StoredMistake[],
  reviews: ReadonlyMap<string, ReviewState>,
  skipped: ReadonlySet<string>,
  now: number,
  fade: (positionKey: string) => number,
): StoredMistake | null {
  const stage = (m: StoredMistake) => puzzleStage(reviews.get(m.id), now);
  const waiting = puzzles.filter((m) => ['due', 'new'].includes(stage(m)));
  const unskipped = waiting.filter((m) => !skipped.has(m.id));
  const from = unskipped.length ? unskipped : waiting;
  const fresh = from.filter((m) => stage(m) === 'new');
  const weight = (m: StoredMistake) => m.drop * fade(m.positionKey);
  if (fresh.length) return fresh.reduce((a, b) => (weight(b) > weight(a) ? b : a));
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
