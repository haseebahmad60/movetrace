import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mergeResults,
  START_RATING,
  type DrillState,
  type Game,
  type Rating,
  type TrainingResults,
} from '@movetrace/core';
import {
  dataOfOtherLogin,
  getSyncStatus,
  keepOut,
  loggedInAs,
  queueEverything,
  queueResults,
  queueSync,
  resetSyncForTests,
  syncNow,
} from '../src/account/sync';
import { db, type StoredMistake } from '../src/data/db';
import { loadDrills, saveDrillRound } from '../src/dejavu/drills';
import { loadPractice, savePractice } from '../src/puzzles/practice';
import { loadPuzzleRating } from '../src/puzzles/puzzles';
import { loadWonBacks, saveNotWon, saveWonBack } from '../src/win/slipped-wins';

/* Drills, games won back, Lichess puzzles and ratings on every device (D-629). */

const ann = { id: 'u1', email: 'ann@example.com' };
const bob = { id: 'u2', email: 'bob@example.com' };

const KEY = 'white|rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -';
const OTHER = 'black|rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -';
const spot = (key: string) => ({ key, positions: [] });
const drill = (more: Partial<DrillState> = {}): DrillState => ({
  clean: 1,
  rounds: 1,
  firstAt: 100,
  lastAt: 100,
  doneAt: null,
  ...more,
});
const rating = (value: number, games: number): Rating => ({
  ...START_RATING,
  rating: value,
  games,
});
const set = (key: string, value: unknown) => db.settings.put({ key, value });

/** What the account has. The cursor is the revision, as on the real server. */
let there: TrainingResults;
let revision: number;
let goal: number;
let sent: TrainingResults[];
/** An API from before D-629 leaves the results out. */
let old: boolean;
/** The next upload breaks off. */
let broken: boolean;
/** Something the player does while the upload is on its way. */
let meanwhile: (() => Promise<unknown>) | null;

beforeEach(() => {
  resetSyncForTests();
  there = {};
  revision = 0;
  goal = 10;
  sent = [];
  old = false;
  broken = false;
  meanwhile = null;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const json = (data: object) => new Response(JSON.stringify(data));
    if (url === '/api/sync/results') {
      if (broken) {
        broken = false;
        throw new TypeError('Failed to fetch');
      }
      await meanwhile?.();
      const body = JSON.parse(String(init.body)) as TrainingResults;
      sent.push(body);
      const all = mergeResults(there, body);
      if (JSON.stringify(all) !== JSON.stringify(there)) revision++;
      there = all;
      return new Response(null, { status: 204 });
    }
    if (url === '/api/settings') {
      goal = JSON.parse(String(init.body)).dailyGoal;
      return new Response(null, { status: 204 });
    }
    if (url === '/api/sync/games') return json({ newer: [] });
    if (!url.startsWith('/api/sync/changes')) return json({ savedIds: [], skippedIds: [] });
    const query = new URL(url, 'http://x').searchParams;
    expect(query.get('results')).toBe('1');
    return json({
      accounts: [],
      mistakes: [],
      reviews: [],
      attempts: [],
      settings: { dailyGoal: goal },
      analyses: [],
      goodMoves: true,
      ...(!old && { results: Number(query.get('cursor') ?? 0) < revision ? there : {} }),
      cursor: String(old ? 0 : revision),
      more: false,
    });
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(db.tables.map((t) => t.clear()));
});

/** The account gets something from another device. */
function onOtherDevice(results: TrainingResults) {
  there = mergeResults(there, results);
  revision++;
}

describe('sending results', () => {
  it('sends everything once, also what is older than this, and then only what is new', async () => {
    await set('drills', { [KEY]: drill() });
    await set('winBacks', { 'chesscom:7': { at: 5, clean: true } });
    await set('lichessPractice', {
      rating: rating(1100, 1),
      done: { abc12: { at: 6, solved: true } },
    });
    await set('puzzleRating', rating(900, 40));
    await loggedInAs(ann);
    await syncNow();
    expect(sent).toEqual([
      {
        drills: { [KEY]: drill() },
        winBacks: { 'chesscom:7': { at: 5, clean: true } },
        lichess: { abc12: { at: 6, solved: true } },
        ratings: { puzzles: rating(900, 40), lichess: rating(1100, 1) },
      },
    ]);

    // What this browser sent comes back once, and is nothing new here.
    expect((await syncNow()).restored.results).toBe(false);
    expect(sent).toHaveLength(1);

    await saveDrillRound(spot(OTHER), true, 3, 200);
    await saveWonBack('chesscom:8', false, 300);
    expect((await syncNow()).progress).toBe(2);
    expect(sent[1]).toEqual({
      drills: { [OTHER]: drill({ firstAt: 200, lastAt: 200 }) },
      winBacks: { 'chesscom:8': { at: 300, clean: false } },
    });
    expect(await db.syncQueue.count()).toBe(0);
  });

  it('sends a Lichess puzzle with the level after it', async () => {
    await loggedInAs(ann);
    await syncNow();
    const puzzle = { id: 'abc12', rating: 1200 } as Parameters<typeof savePractice>[0];
    const { after } = await savePractice(puzzle, true, false, 400);
    await syncNow();
    expect(sent).toEqual([
      { lichess: { abc12: { at: 400, solved: true } }, ratings: { lichess: after.rating } },
    ]);
  });

  it('keeps what could not be sent, and what is done meanwhile', async () => {
    await loggedInAs(ann);
    await syncNow();
    await saveDrillRound(spot(KEY), true, 3, 100);
    broken = true;
    await expect(syncNow()).rejects.toThrow();
    expect(await db.syncQueue.count()).toBe(1);

    meanwhile = async () => {
      meanwhile = null;
      await saveNotWon('chesscom:3');
    };
    await syncNow();
    expect(there).toEqual({ drills: { [KEY]: drill() } });
    expect(await db.syncQueue.count()).toBe(1);
    await syncNow();
    expect(there.winBacks).toEqual({ 'chesscom:3': { at: 0, clean: true } });
  });

  it('waits for a server that knows results', async () => {
    old = true;
    await set('drills', { [KEY]: drill() });
    await loggedInAs(ann);
    await saveDrillRound(spot(OTHER), true, 3, 200);
    await syncNow();
    expect(getSyncStatus().error).toBeNull();
    expect(sent).toEqual([]);

    old = false;
    await syncNow();
    expect(Object.keys(there.drills!).sort()).toEqual([OTHER, KEY]);
    expect(await db.syncQueue.count()).toBe(0);
  });

  it('leaves out the demo, and the second view of a game between two own accounts', async () => {
    await loggedInAs(ann);
    await saveWonBack('chesscom:demo-3', true, 1);
    await saveWonBack('chesscom:4@ann', true, 2);
    await syncNow();
    await saveWonBack('chesscom:demo-5', true, 3);
    await syncNow();
    expect(sent).toEqual([]);
    expect(await db.syncQueue.count()).toBe(0);
    expect(Object.keys(await loadWonBacks())).toHaveLength(3);
  });
});

describe('results from other devices', () => {
  it('puts them together with what is here', async () => {
    await loggedInAs(ann);
    await syncNow();
    await saveDrillRound(spot(KEY), true, 3, 100);
    await saveWonBack('chesscom:7', true, 50);
    await set('puzzleRating', rating(900, 40));
    onOtherDevice({
      drills: { [KEY]: drill({ clean: 2, rounds: 2, lastAt: 700 }) },
      winBacks: { 'chesscom:7': { at: 60, clean: false }, 'chesscom:8': { at: 0, clean: true } },
      lichess: { abc12: { at: 6, solved: false } },
      ratings: { puzzles: rating(1000, 60) },
    });
    expect((await syncNow()).restored.results).toBe(true);
    expect(await loadDrills()).toEqual({ [KEY]: drill({ clean: 2, rounds: 2, lastAt: 700 }) });
    expect(await loadWonBacks()).toEqual({
      'chesscom:7': { at: 60, clean: true },
      'chesscom:8': { at: 0, clean: true },
    });
    expect(await loadPuzzleRating()).toEqual(rating(1000, 60));
    expect((await loadPractice()).done).toEqual({ abc12: { at: 6, solved: false } });
    // The account got the drill and the clean win of this browser too.
    expect(there.winBacks!['chesscom:7']).toEqual({ at: 60, clean: true });
    await syncNow();
    expect((await syncNow()).restored.results).toBe(false);
  });

  it('keeps a rating here that has more puzzles behind it', async () => {
    await set('puzzleRating', rating(900, 40));
    onOtherDevice({ ratings: { puzzles: rating(1000, 3) } });
    await loggedInAs(ann);
    await syncNow();
    expect(await loadPuzzleRating()).toEqual(rating(900, 40));
    expect(there.ratings!.puzzles).toEqual(rating(900, 40));
  });
});

describe('the daily goal', () => {
  const here = async () => (await db.settings.get('dailyGoal'))?.value;

  it('is the one of the account, unless a new one waits here', async () => {
    await set('dailyGoal', 10);
    await loggedInAs(ann);
    goal = 20;
    await syncNow();
    expect(await here()).toBe(20);

    await set('dailyGoal', 5);
    await queueSync('settings', { dailyGoal: 5 });
    await syncNow();
    expect([await here(), goal]).toEqual([5, 5]);
  });
});

describe('another account in the same browser (D-344)', () => {
  beforeEach(async () => {
    await loggedInAs(ann);
    await db.games.put({ id: 'chesscom:1', account: 'ann' } as Game);
    await db.mistakes.put({ id: 'chesscom:1:5', gameId: 'chesscom:1' } as StoredMistake);
    await saveDrillRound(spot(KEY), true, 3, 100);
    await set('puzzleRating', rating(900, 40));
    await set('dailyGoal', 20);
  });

  it('sends nothing from before, and later no level that is somebody else’s', async () => {
    await loggedInAs(bob);
    await syncNow();
    expect(sent).toEqual([]);

    await keepOut();
    await saveDrillRound(spot(OTHER), true, 3, 200);
    await queueResults({ ratings: { puzzles: rating(910, 41) } });
    await syncNow();
    expect(there).toEqual({ drills: { [OTHER]: drill({ firstAt: 200, lastAt: 200 }) } });
    expect((await db.settings.get('dailyGoal'))?.value).toBe(10);
  });

  it('sends nothing either when an older version asked whose this is', async () => {
    await loggedInAs(bob);
    // That version didn't know about results, so it noted nothing about them.
    await db.settings.delete('resultsSent');
    await syncNow();
    await keepOut();
    await syncNow();
    expect(sent).toEqual([]);
  });

  it('sends everything when the player wants that, with the daily goal', async () => {
    await loggedInAs(bob);
    await syncNow();
    await queueEverything();
    await syncNow();
    expect(there.drills).toEqual({ [KEY]: drill() });
    expect(there.ratings).toEqual({ puzzles: rating(900, 40) });
    expect(goal).toBe(20);
  });

  it('also asks when there are only results here', async () => {
    await Promise.all([db.games.clear(), db.mistakes.clear()]);
    await loggedInAs(bob);
    expect(await dataOfOtherLogin()).toBe(ann.email);
  });
});
