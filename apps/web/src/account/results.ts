import {
  mergeResults,
  onCurrentScale,
  plainId,
  practiceStart,
  type PracticeState,
  type Rating,
  type TrainingResults,
} from '@movetrace/core';
import { db, type Setting } from '../data/db';
import { newestGames } from '../data/scope';
import { DEMO_ID } from '../games/demo-file';
import { api } from './api';

/*
 * Drills, games won back, Lichess puzzles and ratings on every device (D-629, learn note 128).
 * In this browser they are four settings rows. What is new also goes into the sync queue, as a
 * small TrainingResults. Sending and reading both put two of them together with mergeResults,
 * so it doesn't matter which device was first.
 */

/** Reads the four settings rows as results, and passes over all other rows. */
export function resultsIn(rows: readonly (Setting | undefined)[]): TrainingResults {
  const value = (key: string) => rows.find((r) => r?.key === key)?.value;
  const practice = value('lichessPractice') as PracticeState | undefined;
  const puzzles = value('puzzleRating') as Rating | undefined;
  const all: TrainingResults = {
    drills: value('drills') as TrainingResults['drills'],
    winBacks: value('winBacks') as TrainingResults['winBacks'],
    lichess: practice?.done,
    ratings: {
      ...(puzzles && onCurrentScale(puzzles) && { puzzles }),
      ...(practice && { lichess: practice.rating }),
    },
  };
  // This changes no result, but gives all of them the same form, so two can be compared as text.
  return mergeResults(all, all);
}

const localResults = async () =>
  resultsIn(await db.settings.bulkGet(['drills', 'winBacks', 'lichessPractice', 'puzzleRating']));
export const haveResults = async () => Object.keys(await localResults()).length > 0;

/**
 * Puts what the account has together with what is here, inside the caller's transaction.
 * Returns whether that changed anything: what this browser sent comes back once.
 */
export async function takeResults(there: TrainingResults): Promise<boolean> {
  if (!Object.keys(there).length) return false;
  const here = await localResults();
  const all = mergeResults(here, there);
  if (JSON.stringify(all) === JSON.stringify(here)) return false;
  const { drills, winBacks, lichess, ratings } = all;
  if (drills) await db.settings.put({ key: 'drills', value: drills });
  if (winBacks) await db.settings.put({ key: 'winBacks', value: winBacks });
  if (ratings?.puzzles) await db.settings.put({ key: 'puzzleRating', value: ratings.puzzles });
  if (lichess || ratings?.lichess) {
    const rating = ratings?.lichess ?? practiceStart(await newestGames(50));
    const value: PracticeState = { rating, done: lichess ?? {} };
    await db.settings.put({ key: 'lichessPractice', value });
  }
  return true;
}

const SENT = 'resultsSent';
interface Sent {
  /** Who has the results of this browser. */
  userId: string;
  /** False when the older ones are another player's (D-344). Then the ratings are too. */
  own: boolean;
}

/** Nothing from before belongs in this account by itself: the player is asked (D-344). */
export const skipOldResults = (userId: string) =>
  db.settings.put({ key: SENT, value: { userId, own: false } satisfies Sent });

/** The next sync sends everything there is, whoever is logged in. */
export const sendAllResults = () => db.settings.delete(SENT);

/**
 * Two kinds of games won back stay here. The demo games are nobody's own (D-571). And of a game
 * between two accounts of the player, the server can't name the second view (D-272).
 */
function forServer({ winBacks = {}, ...rest }: TrainingResults): TrainingResults {
  const games = Object.entries(winBacks);
  const own = games.filter(([id]) => id === plainId(id) && !id.startsWith(DEMO_ID));
  return mergeResults(rest, { winBacks: Object.fromEntries(own) });
}

/**
 * Sends what is new here, or everything the first time. Returns how many changes went. Only for
 * a server that knows results: the web app and the API don't go live at the same moment.
 */
export async function sendResults(userId: string): Promise<number> {
  const sent = (await db.settings.get(SENT))?.value as Sent | undefined;
  const first = sent?.userId !== userId;
  const queued = (await db.syncQueue.toArray()).filter((i) => i.kind === 'result');
  const news = queued.map((i) => i.payload as TrainingResults);
  const all = first ? await localResults() : news.reduce((a, b) => mergeResults(a, b), {});
  if (!first && !sent.own) delete all.ratings;
  const results = forServer(all);
  if (Object.keys(results).length) await api('POST', '/sync/results', results);
  await db.transaction('rw', db.syncQueue, db.settings, async () => {
    // Only the rows read above: a drill finished meanwhile waits for the next sync.
    await db.syncQueue.bulkDelete(queued.map((i) => i.id!));
    if (first) await db.settings.put({ key: SENT, value: { userId, own: true } satisfies Sent });
  });
  return queued.length;
}
