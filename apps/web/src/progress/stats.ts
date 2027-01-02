import {
  countWaiting,
  distinctPuzzles,
  firstMoverOf,
  gamesSince,
  hasRepetition,
  moverOf,
  gameAccuracy,
  openingFamily,
  openingVariation,
  puzzleStage,
  slippedWin,
  type Conversion,
  type GameStat,
  type Game,
  type ReviewState,
  type TimeClass,
  type Waiting,
} from '@movetrace/core';
import {
  analysisTimes,
  db,
  eachOf,
  type BrilliantMoves,
  type GameAnalysis,
  type StoredMistake,
} from '../data/db';
import { skippedPuzzles } from '../puzzles/skips';
import { gameForToday, type SlippedGame } from '../win/slipped-wins';
import {
  accountsWithoutGames,
  scopedGames,
  scopedGamesNewestFirst,
  scopedMistakes,
} from '../data/scope';

/** What an analysis says about its game. */
interface Scores {
  /** Null when the game isn't analyzed yet, and in a game without moves. */
  accuracy: number | null;
  /** The opponent's accuracy in the same game: how hard the game was says a lot (D-510). */
  opponentAccuracy: number | null;
  /** The player had a winning position at some point. */
  wasWinning: boolean;
  /** The move that let the win slip. Null when nothing slipped: never winning, or won. */
  slipPly: number | null;
  /**
   * The game comes back to a position, and was analyzed before the engine knew the earlier
   * moves (D-274). A new analysis can change its mistakes; in all other games it would not.
   */
  recheck: boolean;
}

export interface GameRow extends Scores {
  game: Game;
  /** Each player's brilliant moves, by ply. Null when there are none, or not yet (D-645). */
  brilliant: { yours: number[]; theirs: number[] } | null;
  analyzed: boolean;
  blunders: number;
  mistakes: number;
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
  /** The puzzle to start with: the newest game's worst one, else the most overdue review. */
  next: StoredMistake | null;
  /** The game that puzzle is from. */
  nextGame: Game | null;
  /** Today's game to win back, until one is done (D-525). */
  slipped: SlippedGame | null;
  /** Without games: the accounts that came with a login, whose games can be fetched (D-630). */
  toFetch: string[];
}

/** The numbers that come from the engine's scores. */
export interface HomeNumbers {
  /** Average of the analyzed games' accuracies. */
  accuracy: number | null;
  blundersPerGame: number | null;
  /** Analyzed games where you were winning at some point, and how many you won. */
  conversion: Conversion;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

async function homeStart(
  games: Game[],
  analyzed: ReadonlySet<string>,
  mistakes: StoredMistake[],
  now: number,
): Promise<HomeStart> {
  const reviewed = new Map((await db.reviews.toArray()).map((r) => [r.puzzleId, r]));
  const since = gamesSince(games.map((g) => g.id));
  const puzzles = distinctPuzzles(mistakes, reviewed, since);
  const scoreAvg = avg(games.map((g) => (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0)));
  const next = nextPuzzle(puzzles, reviewed, await skippedPuzzles(now), now, since);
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
    toFetch: games.length ? [] : await accountsWithoutGames(),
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

const NO_SCORES: Scores = {
  accuracy: null,
  opponentAccuracy: null,
  wasWinning: false,
  slipPly: null,
  recheck: false,
};

function scoresFrom({ positions }: GameAnalysis, game: Game): Scores {
  const first = firstMoverOf(game.pgn);
  const slipped = slippedWin(positions, game.color, first);
  return {
    accuracy: gameAccuracy(positions, game.color, first),
    opponentAccuracy: gameAccuracy(positions, game.color === 'white' ? 'black' : 'white', first),
    wasWinning: slipped !== null,
    slipPly: game.result === 'win' || !slipped ? null : slipped.slip,
    recheck: false,
  };
}

/** The scores worked out so far, by game, with the moment of the analysis they come from. */
const known = new Map<string, { analyzedAt: number | null; scores: Scores }>();

/**
 * Adds what the engine found in each game. The Games page asks after every analyzed game, and
 * with thousands of them, reading every analysis again stopped it for most of a second. So
 * only the new ones are read: the index on `analyzedAt` says which (D-532).
 */
export async function withScores(games: readonly Game[]): Promise<GameRow[]> {
  const [analyzedAt, mistakes, blunders, brilliants] = await Promise.all([
    analysisTimes(),
    // The id of a mistake starts with its game, so no mistake is read either.
    db.mistakes.toCollection().primaryKeys(),
    db.mistakes.where('kind').equals('blunder').primaryKeys(),
    gamesWithBrilliant(),
  ]);
  const shining = new Map(brilliants.map((b) => [b.gameId, b]));
  const fresh = new Map(
    games
      .filter(({ id }) => analyzedAt.has(id))
      .filter(({ id }) => known.get(id)?.analyzedAt !== analyzedAt.get(id))
      .map((game) => [game.id, game]),
  );
  const old: string[] = [];
  await eachOf('analyses', [...fresh.keys()], (a) => {
    const scores = scoresFrom(a, fresh.get(a.gameId)!);
    // Whether an old game comes back to a position shows once its positions are saved. Until
    // then its time is not kept, so it is asked again.
    known.set(a.gameId, { analyzedAt: a.history ? a.analyzedAt : null, scores });
    if (!a.history) old.push(a.gameId);
  });
  await eachOf('gameKeys', old, ({ gameId, keys }) => {
    const { scores } = known.get(gameId)!;
    known.set(gameId, {
      analyzedAt: analyzedAt.get(gameId)!,
      scores: { ...scores, recheck: hasRepetition(keys) },
    });
  });

  const count = (of: string[]) => {
    const n = new Map<string, number>();
    for (const id of of) {
      const gameId = id.slice(0, id.lastIndexOf(':'));
      n.set(gameId, (n.get(gameId) ?? 0) + 1);
    }
    return n;
  };
  const [wrong, worst] = [count(mistakes), count(blunders)];
  return games.map((game) => {
    const { id } = game;
    const analyzed = analyzedAt.has(id);
    const n = worst.get(id) ?? 0;
    return {
      game,
      ...((analyzed && known.get(id)?.scores) || NO_SCORES),
      brilliant: brilliantOf(game, shining.get(id), analyzedAt.get(id)),
      analyzed,
      blunders: n,
      mistakes: (wrong.get(id) ?? 0) - n,
    };
  });
}

/** Whose brilliant moves these are. Those of an older analysis don't count. */
function brilliantOf(
  game: Game,
  found: BrilliantMoves | undefined,
  analyzedAt: number | undefined,
): GameRow['brilliant'] {
  if (!found || found.analyzedAt !== analyzedAt) return null;
  const first = firstMoverOf(game.pgn);
  const by = (mine: boolean) =>
    found.plies.filter((ply) => (moverOf(ply, first) === game.color) === mine);
  return { yours: by(true), theirs: by(false) };
}

/** Only the games with a brilliant move, without reading the others. */
const gamesWithBrilliant = () => db.brilliants.where('plies').aboveOrEqual(0).distinct().toArray();

export interface BrilliantTotal {
  yours: number;
  theirs: number;
}

/** How many brilliant moves there are, in one time control and in all of them (D-646). */
export async function brilliantTotals(
  timeClass: TimeClass,
): Promise<{ here: BrilliantTotal; all: BrilliantTotal }> {
  const [found, times] = await Promise.all([gamesWithBrilliant(), analysisTimes()]);
  const games = new Map((await scopedGames()).map((g) => [g.id, g]));
  const here = { yours: 0, theirs: 0 };
  const all = { yours: 0, theirs: 0 };
  for (const b of found) {
    const game = games.get(b.gameId);
    const moves = game && brilliantOf(game, b, times.get(b.gameId));
    if (!moves) continue;
    for (const sum of game.timeClass === timeClass ? [here, all] : [all]) {
      sum.yours += moves.yours.length;
      sum.theirs += moves.theirs.length;
    }
  }
  return { here, all };
}

/** The chosen account's games with their scores, newest first. */
export const loadGameRows = async () => withScores(await scopedGamesNewestFirst());

/**
 * The puzzle on the home page: the new one that cost the most in the newest game
 * that has one (D-653), like in the queue, else the most overdue review (D-220). One skipped today only when nothing else
 * waits.
 */
export function nextPuzzle(
  puzzles: StoredMistake[],
  reviews: ReadonlyMap<string, ReviewState>,
  skipped: ReadonlySet<string>,
  now: number,
  since: (gameId: string) => number,
): StoredMistake | null {
  const stage = (m: StoredMistake) => puzzleStage(reviews.get(m.id), now);
  const waiting = puzzles.filter((m) => ['due', 'new'].includes(stage(m)));
  const unskipped = waiting.filter((m) => !skipped.has(m.id));
  const from = unskipped.length ? unskipped : waiting;
  const fresh = from.filter((m) => stage(m) === 'new');
  const first = (a: StoredMistake, b: StoredMistake) =>
    since(a.gameId) - since(b.gameId) || b.drop - a.drop;
  if (fresh.length) return fresh.reduce((a, b) => (first(a, b) <= 0 ? a : b));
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
