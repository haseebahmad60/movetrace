import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '@movetrace/core';
import { db, type StoredMistake } from '../src/data/db';
import {
  accountDeleted,
  dataOfOtherLogin,
  getSyncStatus,
  keepOut,
  lastLogin,
  loggedInAs,
  percent,
  planProgress,
  queueEverything,
  queueSync,
  resetSyncForTests,
  setSignedIn,
  syncNow,
} from '../src/account/sync';

/**
 * A pretend API with the same rules as apps/api/src/routes/sync.ts: progress for a puzzle
 * whose game the server doesn't have is skipped, and its client id comes back in skippedIds.
 */
function fakeServer() {
  const games = new Set<string>();
  const attempts = new Set<string>();
  const reviews = new Map<string, number>();
  /** Puzzle ids whose mistake a newer analysis dropped (D-060). */
  const archived = new Set<string>();
  const sentGames: { platformGameId: string; mistakesComplete?: boolean }[] = [];
  const calls: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let failNext = 0;
  let oldServer = false;
  /** Pages of /sync/changes. The cursor is simply the number of pages read. */
  const pages: Record<string, unknown>[] = [];
  /** What the server makes of the reviews it gets (D-261). */
  let settled: unknown[] = [];
  /** Games the server has a newer analysis of (D-273). */
  let newer: unknown[] = [];

  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    calls.push(`${init.method} ${url}`);
    if (failNext > 0) {
      failNext--;
      throw new TypeError('Failed to fetch');
    }
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    if (url === '/api/sync/games') {
      for (const g of body.games) {
        games.add(g.platformGameId);
        sentGames.push(g);
      }
      return json({ saved: { games: body.games.length, mistakes: 0 }, newer });
    }
    if (url === '/api/sync/progress') {
      const savedIds: number[] = [];
      const skippedIds: number[] = [];
      const rejectedIds: number[] = [];
      for (const r of body.reviews) {
        if (archived.has(r.puzzleId)) rejectedIds.push(r.clientId);
        else if (games.has(r.puzzleId.split(':')[1])) {
          savedIds.push(r.clientId);
          reviews.set(r.puzzleId, r.successStreak);
        } else skippedIds.push(r.clientId);
      }
      for (const a of body.attempts) {
        if (archived.has(a.puzzleId)) rejectedIds.push(a.clientId);
        else if (games.has(a.puzzleId.split(':')[1])) {
          savedIds.push(a.clientId);
          attempts.add(`${a.puzzleId}@${a.attemptedAt}`);
        } else skippedIds.push(a.clientId);
      }
      const counts = { saved: savedIds.length, skipped: skippedIds.length };
      return json(
        oldServer ? counts : { ...counts, savedIds, skippedIds, rejectedIds, reviews: settled },
      );
    }
    if (url.startsWith('/api/sync/changes')) {
      const at = Number(new URL(url, 'http://x').searchParams.get('cursor') ?? 0);
      return json({
        accounts: [],
        mistakes: [],
        reviews: [],
        attempts: [],
        settings: { dailyGoal: 5 },
        ...pages[at],
        cursor: String(Math.min(at + 1, pages.length)),
        more: at + 1 < pages.length,
        total: pages.slice(at).reduce((n, p) => n + Object.values(p).flat().length, 0),
      });
    }
    if (url === '/api/settings') return new Response(null, { status: 204 });
    return json({ error: 'not found' }, 404);
  });
  return {
    fetchMock,
    games,
    attempts,
    reviews,
    archived,
    sentGames,
    calls,
    pages,
    haveNewer(...games: unknown[]) {
      newer = games;
    },
    settle(...reviews: unknown[]) {
      settled = reviews;
    },
    get maxInFlight() {
      return maxInFlight;
    },
    failNextRequests(n: number) {
      failNext = n;
    },
    actLikeOldServer() {
      oldServer = true;
    },
  };
}

function game(platformGameId: string): Game {
  return {
    id: `chesscom:${platformGameId}`,
    platform: 'chesscom',
    platformGameId,
    account: 'tester',
    url: `https://www.chess.com/game/live/${platformGameId}`,
    pgn: '',
    playedAt: Date.UTC(2026, 10, 1),
    timeClass: 'rapid',
    timeControl: '600',
    color: 'white',
    result: 'win',
    opponent: 'someone',
    playerRating: null,
    opponentRating: null,
    openingEco: null,
  };
}

const attempt = (gid: string, at: number) => ({
  puzzleId: `chesscom:${gid}:5`,
  solved: true,
  secondsTaken: 10,
  attemptedAt: at,
});
const review = (gid: string, successStreak: number) => ({
  puzzleId: `chesscom:${gid}:5`,
  dueAt: Date.UTC(2026, 11, 1),
  intervalDays: 1,
  ease: 2.5,
  successStreak,
  retired: false,
});

let server: ReturnType<typeof fakeServer>;

beforeEach(async () => {
  resetSyncForTests();
  await db.delete();
  await db.open();
  server = fakeServer();
  vi.stubGlobal('fetch', server.fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('syncNow', () => {
  it('drops rows for an archived puzzle instead of retrying them forever (D-060)', async () => {
    server.games.add('6');
    server.archived.add('chesscom:6:5');
    await queueSync('attempt', { ...attempt('6', 600), moves: 2 });
    await queueSync('review', review('6', 1));
    const res = await syncNow();
    expect(res.skipped).toBe(0);
    expect(await db.syncQueue.count()).toBe(0);
    // The attempt itself stays in this browser's history.
  });

  it('marks a game sent with its analysis as the complete mistake set (D-060)', async () => {
    await db.games.bulkPut([game('7'), game('8')]);
    await db.analyses.put({ gameId: 'chesscom:7', depth: 14, positions: [], analyzedAt: 1, ms: 1 });
    await queueSync('game', { gameId: 'chesscom:7' });
    await queueSync('game', { gameId: 'chesscom:8' });
    await syncNow();
    const byId = new Map(server.sentGames.map((g) => [g.platformGameId, g.mistakesComplete]));
    expect(byId.get('7')).toBe(true);
    // Not analyzed here: its mistakes may have come from the server, so nothing is archived.
    expect(byId.get('8')).toBe(false);
  });

  it('marks an unanalyzed game as complete when a backup reset its mistakes (D-071)', async () => {
    await db.games.put(game('9'));
    await queueSync('game', { gameId: 'chesscom:9' });
    await queueSync('game', { gameId: 'chesscom:9', mistakesComplete: true });
    await syncNow();
    expect(server.sentGames).toEqual([
      expect.objectContaining({ platformGameId: '9', mistakesComplete: true, mistakes: [] }),
    ]);
  });

  it('keeps skipped items and deletes only the saved ones', async () => {
    server.games.add('1'); // already on the server
    await queueSync('attempt', attempt('1', 100));
    await queueSync('attempt', attempt('2', 200)); // game 2 is not in this browser either

    const res = await syncNow();
    expect(res).toMatchObject({ progress: 1, skipped: 1 });
    const left = await db.syncQueue.toArray();
    expect(left.map((i) => (i.payload as { puzzleId: string }).puzzleId)).toEqual(['chesscom:2:5']);
  });

  it('sends the missing game and retries the skipped item in the same sync', async () => {
    await db.games.put(game('3'));
    // The attempt is queued but its game never was (an older client, or a lost row).
    await queueSync('attempt', attempt('3', 300));

    const res = await syncNow();
    expect(res).toMatchObject({ games: 1, progress: 1, skipped: 0 });
    expect(server.attempts.has('chesscom:3:5@300')).toBe(true);
    expect(await db.syncQueue.count()).toBe(0);
    expect(server.calls.slice(0, 3)).toEqual([
      'POST /api/sync/progress',
      'POST /api/sync/games',
      'POST /api/sync/progress',
    ]);
  });

  it('retries a skipped item on a later sync once its game exists', async () => {
    await queueSync('review', review('4', 1));
    await syncNow();
    expect(await db.syncQueue.count()).toBe(1);

    await db.games.put(game('4')); // imported later
    await syncNow();
    expect(await db.syncQueue.count()).toBe(0);
    expect(server.reviews.get('chesscom:4:5')).toBe(1);
  });

  it('deletes nothing when the request fails', async () => {
    server.games.add('5');
    await queueSync('attempt', attempt('5', 500));
    await queueSync('review', review('5', 1));
    server.failNextRequests(1);
    await expect(syncNow()).rejects.toThrow();
    expect(await db.syncQueue.count()).toBe(2);

    // Recovery: the next sync sends both.
    await syncNow();
    expect(await db.syncQueue.count()).toBe(0);
    expect(server.attempts.size).toBe(1);
  });

  it('sends a repeated attempt once and only the newest review of a puzzle', async () => {
    server.games.add('6');
    await queueSync('attempt', attempt('6', 600));
    await queueSync('attempt', attempt('6', 600));
    await queueSync('review', review('6', 1));
    await queueSync('review', review('6', 2));

    await syncNow();
    const body = JSON.parse(String(server.fetchMock.mock.calls[0]![1].body));
    expect(body.attempts).toHaveLength(1);
    expect(body.reviews).toHaveLength(1);
    expect(body.reviews[0].successStreak).toBe(2);
    expect(await db.syncQueue.count()).toBe(0);
  });

  it('tries again by itself after a failure, also when the player started it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    await setSignedIn(true);
    await vi.advanceTimersByTimeAsync(1_100); // the sync that follows a login
    await vi.waitFor(() => expect(getSyncStatus().lastSyncedAt).not.toBeNull());
    server.failNextRequests(1);
    await expect(syncNow()).rejects.toThrow();
    expect(getSyncStatus().error).toContain('It will try again');
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.waitFor(() => expect(getSyncStatus()).toMatchObject({ syncing: false, error: null }));
  });

  it('never runs two syncs at once', async () => {
    server.games.add('7');
    await queueSync('attempt', attempt('7', 700));
    const a = syncNow();
    const b = syncNow();
    const c = syncNow();
    expect(b).toBe(c); // calls made while one is running share one follow-up run
    await Promise.all([a, b, c]);
    expect(server.maxInFlight).toBe(1);
    expect(server.attempts.size).toBe(1);
  });

  it('with an older server that only returns counts, keeps the batch if anything was skipped', async () => {
    server.actLikeOldServer();
    server.games.add('8');
    await queueSync('attempt', attempt('8', 800));
    await queueSync('attempt', attempt('9', 900));
    await syncNow();
    expect(await db.syncQueue.count()).toBe(2);
  });

  it('sends only the newest settings', async () => {
    await queueSync('settings', { dailyGoal: 5 });
    await queueSync('settings', { dailyGoal: 10 });
    await syncNow();
    const put = server.fetchMock.mock.calls.find((c) => c[0] === '/api/settings')!;
    expect(JSON.parse(String(put[1].body))).toEqual({ dailyGoal: 10 });
    expect(await db.syncQueue.count()).toBe(0);
  });
});

const mistakeRow = (gid: string, ply = 5) => ({
  gameId: `chesscom:${gid}`,
  platformGameId: gid,
  ply,
  fenBefore: '4k3/8/8/8/8/8/R7/1R2K3 w - - 0 1',
  playedSan: 'Kd2',
  playedUci: 'e1d2',
  bestUci: 'a2a7',
  kind: 'missed_win',
  winBefore: 75,
  winAfter: 50,
  phase: 'endgame',
  clockSeconds: 30,
  positionKey: 'k',
  structureKey: 's',
  motifs: [],
});
const P1 = 'chesscom:1:5';

describe('reading from the server in pages (D-260)', () => {
  it('restores every page, and the next sync asks only for what is new', async () => {
    server.pages.push(
      { mistakes: [mistakeRow('1'), mistakeRow('2')] },
      { reviews: [{ ...review('1', 2), revision: 7 }], attempts: [attempt('1', 100)] },
    );
    const res = await syncNow();
    expect(res.restored).toEqual({ mistakes: 2, reviews: 1, attempts: 1, results: false });
    expect(await db.mistakes.get(P1)).toMatchObject({ drop: 25 });
    expect(await db.reviews.get(P1)).toMatchObject({ successStreak: 2, revision: 7 });
    server.calls.length = 0;
    await syncNow();
    expect(server.calls.at(-1)).toContain('cursor=2');
    expect(server.calls).toHaveLength(2); // the attempt had no stamps, so it goes back once
    expect(await db.attempts.count()).toBe(1);
  });

  it('goes on after the last page that arrived when the connection breaks', async () => {
    const many = Array.from({ length: 600 }, (_, k) => mistakeRow('1', k));
    server.pages.push({ mistakes: many }, { mistakes: [mistakeRow('2')] });
    const real = server.fetchMock.getMockImplementation()!;
    let n = 0;
    server.fetchMock.mockImplementation(async (url, init) => {
      if (++n === 2) throw new TypeError('Failed to fetch');
      return real(url, init);
    });
    await expect(syncNow()).rejects.toThrow();
    expect(await db.mistakes.count()).toBe(600);
    expect(getSyncStatus().error).toContain('99% restored');

    resetSyncForTests(); // the page was reloaded
    const res = await syncNow();
    expect(res.restored.mistakes).toBe(1);
    expect(server.calls.filter((c) => c.includes('changes'))).toHaveLength(2);
    expect(getSyncStatus()).toMatchObject({ error: null, restoring: null });
  });

  it('keeps saying how far a restore got when the next try fails too, and counts on', async () => {
    const some = (gid: string, n: number) =>
      Array.from({ length: n }, (_, k) => mistakeRow(gid, k));
    server.pages.push({ mistakes: some('1', 400) }, { mistakes: some('2', 200) });
    const real = server.fetchMock.getMockImplementation()!;
    let n = 0;
    server.fetchMock.mockImplementation(async (url, init) => {
      if (++n === 2 || n === 3) throw new TypeError('Failed to fetch');
      return real(url, init);
    });
    await expect(syncNow()).rejects.toThrow();
    const said = getSyncStatus().error;
    expect(said).toMatch(/^Your progress is \d+% restored\./);
    await expect(syncNow()).rejects.toThrow();
    expect(getSyncStatus().error).toBe(said);
    await syncNow();
    expect(await db.mistakes.count()).toBe(600);
    expect(getSyncStatus()).toMatchObject({ error: null, restoring: null });
  });

  it('takes the newer review of another device, but not over one still to be sent', async () => {
    await db.reviews.bulkPut([
      { ...review('1', 1), revision: 3 },
      { ...review('2', 1), revision: 3 },
    ]);
    await queueSync('review', review('2', 2)); // the server skips it: its game is missing
    server.pages.push({
      reviews: [
        { ...review('1', 3), revision: 9 },
        { ...review('2', 0), revision: 9 },
      ],
    });
    await syncNow();
    expect(await db.reviews.get(P1)).toMatchObject({ successStreak: 3, revision: 9 });
    expect(await db.reviews.get('chesscom:2:5')).toMatchObject({ successStreak: 1, revision: 3 });
  });

  it('percent stays between 0 and 100', () => {
    expect(percent({ done: 0, total: 0 })).toBe(0);
    expect(percent({ done: 5, total: 4 })).toBe(100);
  });
});

describe('reviews and their server version (D-261)', () => {
  const sentReviews = (call: number) =>
    JSON.parse(String(server.fetchMock.mock.calls[call]![1].body)) as {
      device: string;
      reviews: { baseRevision?: number }[];
    };

  it('names the version it was built on, and remembers the new one', async () => {
    server.games.add('1');
    await db.reviews.put(review('1', 1));
    await queueSync('review', review('1', 1));
    server.settle({ puzzleId: P1, revision: 4 });
    await syncNow();
    expect(sentReviews(0).reviews[0]).not.toHaveProperty('baseRevision');
    expect(await db.reviews.get(P1)).toMatchObject({ successStreak: 1, revision: 4 });

    server.fetchMock.mockClear();
    await queueSync('review', review('1', 2));
    await syncNow();
    expect(sentReviews(0).reviews[0]!.baseRevision).toBe(4);
  });

  it('uses the same device name every time', async () => {
    server.games.add('1');
    await queueSync('attempt', attempt('1', 1));
    await syncNow();
    const first = sentReviews(0).device;
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    server.fetchMock.mockClear();
    await queueSync('attempt', attempt('1', 2));
    await syncNow();
    expect(sentReviews(0).device).toBe(first);
  });

  it('takes over the merged state when another device had changed the puzzle', async () => {
    server.games.add('1');
    await db.reviews.put({ ...review('1', 3), revision: 4 });
    await queueSync('review', review('1', 3));
    server.settle({ puzzleId: P1, revision: 8, state: review('1', 0) });
    await syncNow();
    expect(await db.reviews.get(P1)).toMatchObject({ successStreak: 0, revision: 8 });
  });

  it('leaves the state alone when the puzzle was practiced again during the sync', async () => {
    server.games.add('1');
    await db.reviews.put({ ...review('1', 3), revision: 4 });
    await queueSync('review', review('1', 3));
    server.settle({ puzzleId: P1, revision: 8, state: review('1', 0) });
    // The player answers it once more while the request is on its way.
    const real = server.fetchMock.getMockImplementation()!;
    server.fetchMock.mockImplementationOnce(async (url, init) => {
      await db.reviews.put({ ...review('1', 4), revision: 4 });
      await queueSync('review', review('1', 4));
      return real(url, init);
    });
    await syncNow();
    expect(await db.reviews.get(P1)).toMatchObject({ successStreak: 4, revision: 4 });
    expect(await db.syncQueue.count()).toBe(1);
  });
});

describe('planProgress', () => {
  it('groups older reviews under the newest one', () => {
    const plan = planProgress([
      { id: 1, kind: 'review', payload: review('1', 1), createdAt: 1 },
      { id: 2, kind: 'review', payload: review('1', 2), createdAt: 2 },
      { id: 3, kind: 'attempt', payload: attempt('1', 5), createdAt: 3 },
    ]);
    expect(plan.reviews).toHaveLength(1);
    expect(plan.reviews[0]).toMatchObject({ clientId: 2, rows: [1, 2] });
    expect(plan.reviews[0]!.body).toMatchObject({ successStreak: 2, updatedAt: 2 });
    expect(plan.attempts[0]).toMatchObject({ clientId: 3, rows: [3] });
  });
});

describe('two players, one game (D-272)', () => {
  // White is "tester", Black is "someone". Even plies are White's.
  async function bothViews() {
    await db.games.bulkPut([
      game('7'),
      { ...game('7'), id: 'chesscom:7@someone', account: 'someone', color: 'black' },
    ]);
  }
  const at = (id: string, ply: number) => ({ ...review('7', 1), puzzleId: `${id}:${ply}` });

  it('sends each game under its own account, and puzzles by the name the server knows', async () => {
    await bothViews();
    await queueSync('game', { gameId: 'chesscom:7' });
    await queueSync('game', { gameId: 'chesscom:7@someone' });
    const mine = at('chesscom:7@someone', 5);
    await db.reviews.put(mine);
    await queueSync('review', mine);
    server.settle({ puzzleId: 'chesscom:7:5', revision: 9 });
    await syncNow();
    const bodies = server.fetchMock.mock.calls
      .filter(([url]) => url === '/api/sync/games')
      .map(([, init]) => JSON.parse(String(init.body)));
    expect(bodies.map((b) => [b.account.username, b.games[0].platformGameId])).toEqual([
      ['tester', '7'],
      ['someone', '7'],
    ]);
    expect([...server.reviews.keys()]).toEqual(['chesscom:7:5']);
    // The answer lands on the right row here.
    expect(await db.reviews.toArray()).toEqual([{ ...mine, revision: 9 }]);
    expect(await db.syncQueue.count()).toBe(0);
  });

  it('gives what it reads to the player who made the move', async () => {
    await bothViews();
    server.pages.push({
      mistakes: [mistakeRow('7', 4), mistakeRow('7', 5)],
      reviews: [
        { ...at('chesscom:7', 4), revision: 1 },
        { ...at('chesscom:7', 5), revision: 2 },
      ],
      attempts: [{ ...attempt('7', 100), kind: 'blunder' }],
    });
    await syncNow();
    const ids = ['chesscom:7:4', 'chesscom:7@someone:5'];
    expect(await db.mistakes.toCollection().primaryKeys()).toEqual(ids);
    expect(await db.reviews.toCollection().primaryKeys()).toEqual(ids);
    expect((await db.attempts.toArray()).map((a) => a.puzzleId)).toEqual([ids[1]]);
  });
});

describe('a game analyzed on two devices (D-273)', () => {
  const analyzed = (analyzedAt: number) =>
    db.analyses.put({ gameId: 'chesscom:1', depth: 14, positions: [], analyzedAt, ms: 1 });
  const local = (ply: number, more = {}) => {
    const { platformGameId: _p, ...m } = mistakeRow('1', ply);
    return db.mistakes.put({
      ...m,
      id: `chesscom:1:${ply}`,
      drop: 25,
      clockBefore: 60,
      bestLine: ['a2a7'],
      ...more,
    } as never);
  };
  const plies = async () => (await db.mistakes.toArray()).map((m) => m.ply);
  beforeEach(async () => {
    await db.games.put(game('1'));
  });

  it('takes a newer analysis, also what it dropped, and keeps engine lines that still fit', async () => {
    await analyzed(100);
    await local(4);
    await local(6);
    server.pages.push(
      { mistakes: [{ ...mistakeRow('1', 4), winAfter: 40, analyzedAt: 200 }] },
      {
        mistakes: [
          { ...mistakeRow('1', 6), analyzedAt: 200, archived: true },
          { ...mistakeRow('1', 8), analyzedAt: 200 },
        ],
      },
    );
    await syncNow();
    expect(await plies()).toEqual([4, 8]);
    expect(await db.mistakes.get('chesscom:1:4')).toMatchObject({
      drop: 35,
      clockBefore: 60,
      bestLine: ['a2a7'],
    });
    expect(await db.analyses.get('chesscom:1')).toMatchObject({
      analyzedAt: 100,
      supersededAt: 200,
    });
  });

  it('sends the engine lines, and takes them over on a new device (D-278)', async () => {
    await analyzed(100);
    await local(4, { refutationLine: ['e8e7'], drawnBy: 'repetition' });
    await queueSync('game', { gameId: 'chesscom:1' });
    server.pages.push({
      mistakes: [{ ...mistakeRow('9', 6), analyzedAt: 1, bestLine: ['a2a7', 'e8d8', 'b1b8'] }],
    });
    await syncNow();
    const sent = server.sentGames[0] as unknown as { mistakes: object[] };
    expect(sent.mistakes[0]).toMatchObject({
      bestLine: ['a2a7'],
      refutationLine: ['e8e7'],
      drawnBy: 'repetition',
    });
    expect((await db.mistakes.get('chesscom:9:6'))!.bestLine).toHaveLength(3);
  });

  it('keeps its own mistakes when the server has an older analysis', async () => {
    await analyzed(300);
    await local(4);
    server.pages.push({
      mistakes: [
        { ...mistakeRow('1', 4), winAfter: 40, analyzedAt: 200 },
        { ...mistakeRow('1', 6), analyzedAt: 200 },
      ],
    });
    await syncNow();
    expect(await plies()).toEqual([4]);
    expect(await db.mistakes.get('chesscom:1:4')).toMatchObject({ drop: 25 });
  });

  it('catches up at once when an upload turns out to be the older one', async () => {
    await analyzed(100);
    await local(4);
    await db.attempts.add({ ...attempt('1', 5), puzzleId: 'chesscom:1:4' });
    await queueSync('game', { gameId: 'chesscom:1' });
    server.haveNewer({ platformGameId: '1', analyzedAt: 200, mistakes: [mistakeRow('1', 6)] });
    await syncNow();
    expect(await plies()).toEqual([6]);
    // What the player did stays, with the facts of the puzzle that is gone.
    expect(await db.attempts.toArray()).toMatchObject([{ kind: 'missed_win' }]);
    expect((await db.syncQueue.toArray()).some((i) => i.kind === 'game')).toBe(false);
  });
});

describe('whose puzzle it is without its game (D-361)', () => {
  const own = (n: string, ply: number, account?: string) => ({
    ...mistakeRow(n, ply),
    ...(account && { account }),
  });
  const twoAccounts = ['main', 'practice'].map((username) => ({ platform: 'chesscom', username }));
  const owners = async () =>
    (await db.mistakes.toArray()).map((m) => [m.id, m.account ?? null]).sort();
  const asked = () => server.calls.filter((c) => c.includes('/sync/changes')).length;

  it('keeps the account the server names', async () => {
    server.pages.push({ accounts: twoAccounts, mistakes: [own('1', 4, 'main')] });
    await syncNow();
    expect(await owners()).toEqual([['chesscom:1:4', 'main']]);
    expect(asked()).toBe(1);
  });

  it('reads everything once more when older puzzles have no account', async () => {
    // Read before the server said it, and practiced since.
    server.pages.push({ accounts: twoAccounts, mistakes: [own('1', 4), own('2', 6)] });
    await syncNow();
    await db.reviews.put({ ...review('1', 3), puzzleId: 'chesscom:1:4' });
    const reviews = await db.reviews.toArray();
    // The server is still the old one: it is asked again next time.
    expect(await db.settings.get('accountsKnown')).toBeUndefined();

    server.pages[0] = {
      accounts: twoAccounts,
      mistakes: [own('1', 4, 'main'), own('2', 6, 'practice')],
    };
    await syncNow();
    expect(await owners()).toEqual([
      ['chesscom:1:4', 'main'],
      ['chesscom:2:6', 'practice'],
    ]);
    expect(await db.reviews.toArray()).toEqual(reviews);
    const before = asked();
    await syncNow();
    expect(asked()).toBe(before + 1);
  });
});

describe('another account in the same browser (D-344)', () => {
  const first = { id: 'u1', email: 'first@example.com' };
  const second = { id: 'u2', email: 'second@example.com' };

  /** A browser whose games, puzzles and tries are all in the first account. */
  beforeEach(async () => {
    await loggedInAs(first);
    await db.games.bulkPut([game('1'), game('2')]);
    await db.mistakes.put({ id: 'chesscom:1:5', gameId: 'chesscom:1', ply: 5 } as StoredMistake);
    await db.reviews.put({ ...review('1', 2), revision: 40 });
    // The puzzle of game 9 is gone since a newer analysis: only the try is left.
    await db.attempts.bulkAdd([attempt('1', 100), attempt('9', 200)]);
    await db.settings.put({ key: 'dailyGoal', value: 10 });
  });
  const queued = async () => (await db.syncQueue.toArray()).map((i) => [i.kind, i.payload]);

  it('says nothing when the same account logs in again', async () => {
    await queueSync('game', { gameId: 'chesscom:1' });
    await loggedInAs(first);
    expect(await dataOfOtherLogin()).toBeNull();
    expect(await db.syncQueue.count()).toBe(1);
  });

  it('asks first, and sends nothing from before until the answer', async () => {
    await queueSync('game', { gameId: 'chesscom:1' });
    await loggedInAs(second);
    expect(await dataOfOtherLogin()).toBe('first@example.com');
    expect(await lastLogin()).toEqual(second);
    await syncNow();
    expect(server.sentGames).toEqual([]);
  });

  it('puts everything in the new account when the player wants that', async () => {
    await loggedInAs(second);
    await queueEverything();
    expect(await dataOfOtherLogin()).toBeNull();
    expect(await queued()).toEqual([
      ['game', { gameId: 'chesscom:1' }],
      ['game', { gameId: 'chesscom:2' }],
      ['attempt', attempt('1', 100)],
      ['review', review('1', 2)],
      ['settings', { dailyGoal: 10 }],
    ]);
    const r = await syncNow();
    expect(r).toMatchObject({ games: 2, progress: 2, skipped: 0 });
    expect(await db.syncQueue.count()).toBe(0);
  });

  it('leaves everything out when the player wants that, also after a new login', async () => {
    await loggedInAs(second);
    await keepOut();
    await loggedInAs(second);
    expect(await dataOfOtherLogin()).toBeNull();
    expect(await queued()).toEqual([]);
  });

  it('has nothing to ask in a browser without games and puzzles', async () => {
    await Promise.all([db.games.clear(), db.mistakes.clear()]);
    await loggedInAs(second);
    expect(await dataOfOtherLogin()).toBeNull();
  });

  it('gives everything to the next account after the first one was deleted', async () => {
    await accountDeleted();
    expect(getSyncStatus()).toMatchObject({ signedIn: false, lastSyncedAt: null });
    await loggedInAs(second);
    expect(await dataOfOtherLogin()).toBeNull();
    const r = await syncNow();
    expect(r).toMatchObject({ games: 2, progress: 2 });
  });
});
