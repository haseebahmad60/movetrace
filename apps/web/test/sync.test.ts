import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '@movetrace/core';
import { db } from '../src/db';
import { planProgress, queueSync, resetSyncForTests, syncNow } from '../src/sync';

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
      return json({ saved: { games: body.games.length, mistakes: 0 } });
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
      return json(oldServer ? counts : { ...counts, savedIds, skippedIds, rejectedIds });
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
    expect(server.calls).toEqual([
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
