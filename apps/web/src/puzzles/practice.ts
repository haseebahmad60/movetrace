import {
  costlyTactics,
  isPracticeAnswer,
  notePractice,
  parsePractice,
  pickPractice,
  PRACTICE_THEMES,
  practiceBands,
  practiceStart,
  practiceTarget,
  practiceThemeOf,
  sideToMove,
  stepBaseline,
  type Insight,
  type PracticePuzzle,
  type PracticeState,
  type PracticeTheme,
  type TacticCost,
} from '@movetrace/core';
import { queueResults } from '../account/sync';
import { db } from '../data/db';
import { reportError } from '../errors';
import { heavy } from '../data/heavy';
import { checkPosition } from './check-engine';
import { judgeMove, type Verdict } from './puzzles';
import { newestGames, scopedGamesNewestFirst, scopedMistakes } from '../data/scope';

/*
 * The browser side of the Lichess practice (D-300 to D-302): which themes fit this player,
 * loading the puzzle files, and keeping what was tried.
 *
 * One settings row, like the Deja vu drills. These are not attempts at the player's own
 * mistakes, so they change no XP, puzzle rating or review schedule. A backup and the account
 * carry them (D-629).
 */
export const PRACTICE_KEY = 'lichessPractice';

/** How many recent games say what costs the player most, and where the level starts. */
const RECENT_GAMES = 100;
const START_GAMES = 50;

export async function loadPractice(): Promise<PracticeState> {
  const saved = (await db.settings.get(PRACTICE_KEY))?.value as PracticeState | undefined;
  if (saved) return saved;
  const recent = await newestGames(START_GAMES);
  return { rating: practiceStart(recent), done: {} };
}

/** Saves one finished puzzle and gives the state before and after it. */
export async function savePractice(
  puzzle: PracticePuzzle,
  solved: boolean,
  usedHelp: boolean,
  now = Date.now(),
): Promise<{ before: PracticeState; after: PracticeState }> {
  // A transaction, so two tabs can't overwrite each other's puzzles.
  return db.transaction('rw', db.settings, db.games, db.syncQueue, async () => {
    const before = await loadPractice();
    const after = notePractice(before, puzzle, solved, usedHelp, now);
    await db.settings.put({ key: PRACTICE_KEY, value: after });
    await queueResults({
      lichess: { [puzzle.id]: after.done[puzzle.id]! },
      ratings: { lichess: after.rating },
    });
    return { before, after };
  });
}

const files = new Map<string, Promise<PracticePuzzle[]>>();

const fileOf = (theme: PracticeTheme, band: number) => `/lichess-puzzles/${theme}-${band}.csv`;

/**
 * Brings the files for the player's level to this device, so there are new puzzles without
 * internet too (D-656). About 400 KB, once. The service worker keeps them and answers from there
 * the next time. Not on a connection where the player saves data.
 */
export async function keepPracticeFiles(): Promise<void> {
  if (!navigator.serviceWorker?.controller || navigator.onLine === false) return;
  const { connection } = navigator as { connection?: { saveData?: boolean } };
  if (connection?.saveData || !(await db.games.count())) return;
  const { rating } = await loadPractice();
  for (const theme of PRACTICE_THEMES)
    for (const band of practiceBands(practiceTarget(rating.rating, theme)))
      await fetch(fileOf(theme, band));
}

/** One puzzle file, kept while the tab is open. A failed download is tried again next time. */
function loadFile(theme: PracticeTheme, band: number): Promise<PracticePuzzle[]> {
  const url = fileOf(theme, band);
  let file = files.get(url);
  if (!file) {
    file = fetch(url).then(async (res) => {
      if (!res.ok) throw new Error(`${url} answered ${res.status}`);
      return parsePractice(await res.text());
    });
    file.catch(() => files.delete(url));
    files.set(url, file);
  }
  return file;
}

/**
 * The next puzzle of a theme at the player's level now, or null when all are done. `without`
 * are the ones skipped on this page.
 */
export async function nextPractice(
  theme: PracticeTheme,
  again: boolean,
  without: ReadonlySet<string> = new Set(),
  now = Date.now(),
): Promise<PracticePuzzle | null> {
  const { rating, done } = await loadPractice();
  const target = practiceTarget(rating.rating, theme);
  const loaded = await Promise.allSettled(practiceBands(target).map((b) => loadFile(theme, b)));
  const pool = loaded.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
  // Without internet, one of the two files may be here.
  if (!pool.length) throw (loaded[0] as PromiseRejectedResult).reason;
  const open = pool.flat().filter((p) => !without.has(p.id));
  return pickPractice(open, done, target, again, now, Math.random);
}

/**
 * Is this move the answer? Only the known solution is, or another checkmate. The engine is
 * asked about other moves, to say why they are wrong, and so that a move that is good too
 * costs nothing: Lichess promises one right move, but a player at the board can't know that.
 */
export async function judgePractice(fen: string, expected: string, uci: string): Promise<Verdict> {
  if (isPracticeAnswer(fen, expected, uci)) return { correct: true };
  try {
    const mover = sideToMove(fen);
    const now = await checkPosition(fen);
    const step = { fen, ply: 0, bestUci: expected, expectedWin: stepBaseline(now.eval, mover) };
    const verdict = await judgeMove(step, uci);
    return verdict.correct ? { correct: false, close: true, inGame: false, why: [] } : verdict;
  } catch (err) {
    // The answer is known without the engine; only the reason is missing.
    reportError(err, 'Explaining a Lichess puzzle move');
    return { correct: false, close: false, inGame: false, why: [] };
  }
}

/** What fits this player: clear weak spots first, else the tactics that cost the most. */
export interface PracticeTopics {
  weak: { theme: PracticeTheme; insight: Insight }[];
  costly: TacticCost[];
  /** Analyzed games behind `costly`. */
  games: number;
}

export async function loadTopics(): Promise<PracticeTopics> {
  const [{ insights }, games, mistakes, analyzed] = await Promise.all([
    heavy.comparison(),
    scopedGamesNewestFirst(),
    scopedMistakes(),
    db.analyses.toCollection().primaryKeys(),
  ]);
  const done = new Set(analyzed);
  const recent = games.filter((g) => done.has(g.id)).slice(0, RECENT_GAMES);
  const ids = new Set(recent.map((g) => g.id));
  const seen = new Set<PracticeTheme>();
  return {
    weak: insights.flatMap((insight) => {
      const theme = practiceThemeOf(insight.filter);
      if (!theme || seen.has(theme)) return [];
      seen.add(theme);
      return [{ theme, insight }];
    }),
    costly: costlyTactics(mistakes.filter((m) => ids.has(m.gameId))),
    games: recent.length,
  };
}

/** The theme to start with. Leaving pieces hanging is where most games are lost. */
export const bestTopic = (t: PracticeTopics): PracticeTheme =>
  t.weak[0]?.theme ?? t.costly[0]?.theme ?? 'hanging_piece';
