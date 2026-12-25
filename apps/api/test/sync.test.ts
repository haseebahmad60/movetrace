import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MOTIFS } from '@movetrace/core';
import { MOTIF_TAGS, mistakeTags, puzzleAttempts, puzzleReviews } from '../src/db/schema';
import { createTestApp, ORIGIN, signUp } from './helpers';

const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';

function gamesPayload(username = 'haseebatchess', platformGameId = '111') {
  return {
    account: { platform: 'chesscom', username },
    games: [
      {
        platformGameId,
        url: `https://www.chess.com/game/live/${platformGameId}`,
        playedAt: Date.UTC(2026, 10, 1),
        timeControl: '600',
        timeClass: 'rapid',
        color: 'black',
        result: 'loss',
        opponent: 'Opponent1',
        openingEco: 'C50',
        analyzedAt: Date.UTC(2026, 10, 2),
        mistakes: [
          {
            ply: 5,
            fenBefore: FEN,
            playedUci: 'g8f6',
            playedSan: 'Nf6',
            bestUci: 'g7g6',
            winBefore: 50,
            winAfter: 0,
            kind: 'blunder',
            phase: 'opening',
            clockSeconds: 580,
            positionKey: FEN.split(' ').slice(0, 4).join(' '),
            structureKey: '8/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/8',
            motifs: ['hanging_piece'],
          },
        ],
      },
    ],
  };
}

describe('sync routes', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let alice: string;
  let bob: string;

  beforeAll(async () => {
    t = await createTestApp();
    alice = (await signUp(t.app, 'alice@example.com')).cookie;
    bob = (await signUp(t.app, 'bob@example.com')).cookie;
  });
  afterAll(() => t.close());

  const send = (method: 'GET' | 'POST' | 'PUT', url: string, cookie?: string, payload?: unknown) =>
    t.app.inject({
      method,
      url,
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
      ...(payload ? { payload: payload as object } : {}),
    });

  it('requires a login', async () => {
    expect((await send('POST', '/api/sync/games', undefined, gamesPayload())).statusCode).toBe(401);
    expect((await send('GET', '/api/sync/state')).statusCode).toBe(401);
  });

  it('saves games, mistakes and motif tags', async () => {
    const res = await send('POST', '/api/sync/games', alice, gamesPayload());
    expect(res.statusCode).toBe(200);
    expect(res.json().saved).toEqual({ games: 1, mistakes: 1, archived: 0 });
    expect(await t.db.select().from(mistakeTags)).toHaveLength(1);
  });

  it('syncing the same game twice does not duplicate it', async () => {
    await send('POST', '/api/sync/games', alice, gamesPayload());
    const state = (await send('GET', '/api/sync/state', alice)).json();
    expect(state.mistakes).toHaveLength(1);
    expect(state.mistakes[0]).toMatchObject({
      gameId: 'chesscom:111',
      ply: 5,
      motifs: ['hanging_piece'],
    });
    expect(state.accounts).toEqual([{ platform: 'chesscom', username: 'haseebatchess' }]);
  });

  it('accepts the line motifs (pin, skewer, ...) and "missed free piece" (D-502)', async () => {
    const payload = gamesPayload('haseebatchess', '555');
    payload.games[0]!.mistakes[0]!.motifs = ['pin', 'deflection', 'free_piece'];
    // A different position, so the repeated-mistakes test below keeps its count.
    payload.games[0]!.mistakes[0]!.positionKey = '8/8/8/8/8/8/8/K6k w - -';
    const res = await send('POST', '/api/sync/games', alice, payload);
    expect(res.statusCode).toBe(200);
    const state = (await send('GET', '/api/sync/state', alice)).json();
    const m = state.mistakes.find((x: { gameId: string }) => x.gameId === 'chesscom:555');
    expect([...m.motifs].sort()).toEqual(['deflection', 'free_piece', 'pin']);
  });

  it('the seeded tag list matches the motifs in core', () => {
    expect([...MOTIF_TAGS]).toEqual([...MOTIFS]);
  });

  it('rejects an invalid game with 400', async () => {
    const bad = gamesPayload();
    (bad.games[0] as { color: string }).color = 'purple';
    expect((await send('POST', '/api/sync/games', alice, bad)).statusCode).toBe(400);
  });

  it('saves reviews and attempts, and ignores a repeated attempt', async () => {
    const attempt = {
      puzzleId: 'chesscom:111:5',
      solved: true,
      secondsTaken: 12,
      attemptedAt: Date.UTC(2026, 10, 3),
    };
    const payload = {
      reviews: [
        {
          puzzleId: 'chesscom:111:5',
          dueAt: Date.UTC(2026, 10, 4),
          intervalDays: 1,
          ease: 2.6,
          successStreak: 1,
          retired: false,
        },
      ],
      attempts: [attempt],
    };
    const res = await send('POST', '/api/sync/progress', alice, payload);
    expect(res.json()).toMatchObject({
      saved: 2,
      skipped: 0,
      rejected: 0,
      savedIds: [],
      skippedIds: [],
      rejectedIds: [],
    });
    await send('POST', '/api/sync/progress', alice, { reviews: [], attempts: [attempt] });
    expect(await t.db.select().from(puzzleAttempts)).toHaveLength(1);

    const state = (await send('GET', '/api/sync/state', alice)).json();
    expect(state.reviews).toEqual([
      expect.objectContaining({ puzzleId: 'chesscom:111:5', successStreak: 1 }),
    ]);
    // Attempts come back too, so XP and streaks follow the user to a new device.
    expect(state.attempts).toEqual([attempt]);
  });

  it('saves the daily goal and returns it with the state', async () => {
    expect((await send('GET', '/api/sync/state', bob)).json().settings).toEqual({ dailyGoal: 5 });
    const res = await send('PUT', '/api/settings', bob, { dailyGoal: 10 });
    expect(res.statusCode).toBe(204);
    expect((await send('GET', '/api/sync/state', bob)).json().settings).toEqual({ dailyGoal: 10 });
  });

  it('rejects a daily goal that is not one of the choices', async () => {
    expect((await send('PUT', '/api/settings', bob, { dailyGoal: 7 })).statusCode).toBe(400);
    expect((await send('PUT', '/api/settings', undefined, { dailyGoal: 5 })).statusCode).toBe(401);
  });

  it("a user cannot touch another user's puzzles (authorization check)", async () => {
    const res = await send('POST', '/api/sync/progress', bob, {
      reviews: [
        {
          puzzleId: 'chesscom:111:5',
          dueAt: 1,
          intervalDays: 0,
          ease: 1.3,
          successStreak: 0,
          retired: false,
        },
      ],
      attempts: [],
    });
    expect(res.json()).toMatchObject({ saved: 0, skipped: 1 });
    const reviews = await t.db.select().from(puzzleReviews);
    expect(reviews).toHaveLength(1);
    expect(reviews[0]!.successStreak).toBe(1);

    const bobState = (await send('GET', '/api/sync/state', bob)).json();
    expect(bobState.mistakes).toHaveLength(0);
  });

  it('repeated-mistakes stats only count positions wrong in 3+ games', async () => {
    for (const id of ['222', '333'])
      await send('POST', '/api/sync/games', alice, gamesPayload('haseebatchess', id));
    const res = (await send('GET', '/api/stats/repeated-mistakes', alice)).json();
    expect(res.positions).toEqual([
      { position_key: FEN.split(' ').slice(0, 4).join(' '), times_wrong: 3, games: 3 },
    ]);
    const bobRes = (await send('GET', '/api/stats/repeated-mistakes', bob)).json();
    expect(bobRes.positions).toEqual([]);
  });

  describe('partial sync (client ids)', () => {
    const review = (
      puzzleId: string,
      clientId: number,
      successStreak: number,
      updatedAt: number,
    ) => ({
      clientId,
      puzzleId,
      dueAt: Date.UTC(2026, 10, 10),
      intervalDays: 3,
      ease: 2.5,
      successStreak,
      retired: false,
      updatedAt,
    });
    const attempt = (puzzleId: string, clientId: number, attemptedAt: number) => ({
      clientId,
      puzzleId,
      solved: false,
      secondsTaken: 30,
      attemptedAt,
    });

    it('lists which items were saved and which were skipped', async () => {
      const carol = (await signUp(t.app, 'carol@example.com')).cookie;
      await send('POST', '/api/sync/games', carol, gamesPayload('carolchess', '900'));
      const res = await send('POST', '/api/sync/progress', carol, {
        reviews: [review('chesscom:900:5', 1, 1, 1000), review('chesscom:901:5', 2, 1, 1000)],
        attempts: [attempt('chesscom:900:5', 3, 5000), attempt('chesscom:901:5', 4, 5000)],
      });
      expect(res.json()).toMatchObject({
        saved: 2,
        skipped: 2,
        savedIds: [1, 3],
        skippedIds: [2, 4],
      });

      // Later the missing game arrives and the same skipped items go through.
      await send('POST', '/api/sync/games', carol, gamesPayload('carolchess', '901'));
      const retry = await send('POST', '/api/sync/progress', carol, {
        reviews: [review('chesscom:901:5', 2, 1, 1000)],
        attempts: [attempt('chesscom:901:5', 4, 5000)],
      });
      expect(retry.json()).toMatchObject({
        saved: 2,
        skipped: 0,
        savedIds: [2, 4],
        skippedIds: [],
      });
      const state = (await send('GET', '/api/sync/state', carol)).json();
      expect(state.attempts).toHaveLength(2);
      expect(state.reviews).toHaveLength(2);
    });

    it('a duplicate attempt counts as saved but is stored once', async () => {
      const dave = (await signUp(t.app, 'dave@example.com')).cookie;
      await send('POST', '/api/sync/games', dave, gamesPayload('davechess', '700'));
      const body = { reviews: [], attempts: [attempt('chesscom:700:5', 9, 7000)] };
      await send('POST', '/api/sync/progress', dave, body);
      const again = await send('POST', '/api/sync/progress', dave, body);
      expect(again.json().savedIds).toEqual([9]);
      const state = (await send('GET', '/api/sync/state', dave)).json();
      expect(state.attempts).toHaveLength(1);
    });

    it('an older review never overwrites a newer one', async () => {
      const erin = (await signUp(t.app, 'erin@example.com')).cookie;
      await send('POST', '/api/sync/games', erin, gamesPayload('erinchess', '800'));
      const newer = Date.UTC(2026, 10, 5);
      const older = Date.UTC(2026, 10, 4);
      await send('POST', '/api/sync/progress', erin, {
        reviews: [review('chesscom:800:5', 1, 3, newer)],
        attempts: [],
      });
      const res = await send('POST', '/api/sync/progress', erin, {
        reviews: [review('chesscom:800:5', 2, 1, older)],
        attempts: [],
      });
      // Accepted (the client may drop it), but the stored state is still the newer one.
      expect(res.json().savedIds).toEqual([2]);
      const state = (await send('GET', '/api/sync/state', erin)).json();
      expect(state.reviews[0].successStreak).toBe(3);
    });

    it('rejects a negative client id', async () => {
      const res = await send('POST', '/api/sync/progress', alice, {
        reviews: [],
        attempts: [attempt('chesscom:111:5', -1, 5000)],
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('reanalysis reconciles mistakes (D-060)', () => {
    // One account for every case (signups are rate limited); each case uses its own
    // Chess.com username, so each has its own copy of game 900.
    let rec: string;
    beforeAll(async () => {
      rec = (await signUp(t.app, 'recon@example.com')).cookie;
    });
    /** The same game with mistakes at the given plies. */
    const GAME_OF: Record<string, string> = {
      rec1: '900',
      carol2: '901',
      dave2: '902',
      fay: '903',
      shared: '904',
      stamps: '905',
    };
    const withPlies = (plies: number[], complete: boolean | undefined, user: string) => {
      const p = gamesPayload(user, GAME_OF[user]);
      const base = p.games[0]!.mistakes[0]!;
      const game = { ...p.games[0]!, mistakes: plies.map((ply) => ({ ...base, ply })) };
      return {
        ...p,
        games: [complete === undefined ? game : { ...game, mistakesComplete: complete }],
      };
    };
    const progress = (plies: number[], clientStart: number, at: number, game = '900') => ({
      reviews: plies.map((ply, i) => ({
        clientId: clientStart + i,
        puzzleId: `chesscom:${game}:${ply}`,
        dueAt: at + 86_400_000,
        intervalDays: 1,
        ease: 2.5,
        successStreak: 1,
        retired: false,
        updatedAt: at,
      })),
      attempts: plies.map((ply, i) => ({
        clientId: clientStart + 100 + i,
        puzzleId: `chesscom:${game}:${ply}`,
        solved: true,
        secondsTaken: 9,
        attemptedAt: at,
        moves: 2,
      })),
    });
    const plies = (state: { mistakes: { ply: number; gameId: string }[] }, game = '900') =>
      state.mistakes
        .filter((m) => m.gameId === `chesscom:${game}`)
        .map((m) => m.ply)
        .sort((a, b) => a - b);

    it('archives mistakes a newer complete analysis drops, and keeps their history', async () => {
      const carol = rec;
      // 1. Four mistakes, then progress on all of them.
      await send('POST', '/api/sync/games', carol, withPlies([5, 7, 9, 11], true, 'rec1'));
      const first = await send(
        'POST',
        '/api/sync/progress',
        carol,
        progress([5, 7, 9, 11], 1, 1e12),
      );
      expect(first.json().savedIds).toHaveLength(8);

      // 2. The same game analyzed again finds only two of them.
      const again = await send('POST', '/api/sync/games', carol, withPlies([5, 7], true, 'rec1'));
      expect(again.json().saved).toEqual({ games: 1, mistakes: 2, archived: 2 });

      // 3. A new device restores the account.
      const state = (await send('GET', '/api/sync/state', carol)).json();

      // 4. Only the current mistakes are active puzzles, with only their reviews.
      expect(plies(state)).toEqual([5, 7]);
      expect(state.reviews.map((r: { puzzleId: string }) => r.puzzleId).sort()).toEqual([
        'chesscom:900:5',
        'chesscom:900:7',
      ]);

      // 5. History is kept: all four attempts come back (XP and streaks need them),
      // with their moves, and the old reviews are still stored.
      expect(state.attempts).toHaveLength(4);
      expect(state.attempts[0].moves).toBe(2);
      const storedReviews = await t.db.select().from(puzzleReviews);
      const storedAttempts = await t.db.select().from(puzzleAttempts);
      expect(storedReviews.length).toBeGreaterThanOrEqual(4);
      expect(storedAttempts.length).toBeGreaterThanOrEqual(4);
    });

    it('keeps attempt stamps, fills gaps from a re-send, also on archived puzzles (D-074)', async () => {
      await send('POST', '/api/sync/games', rec, withPlies([5, 7], true, 'stamps'));
      const at = 2e12;
      const base = progress([5, 7], 500, at, '905');
      // Ply 5 comes stamped; ply 7 comes from an older client without stamps.
      const first = {
        ...base.attempts[0]!,
        kind: 'blunder',
        length: 3,
        usedHelp: true,
        puzzleRating: 1320,
      };
      await send('POST', '/api/sync/progress', rec, {
        reviews: [],
        attempts: [first, base.attempts[1]!],
      });

      // A reanalysis archives ply 7; then the client re-sends that attempt with its stamp.
      await send('POST', '/api/sync/games', rec, withPlies([5], true, 'stamps'));
      const stamped = { ...base.attempts[1]!, clientId: 700, kind: 'mistake', length: 1 };
      const res = await send('POST', '/api/sync/progress', rec, {
        reviews: [],
        attempts: [stamped],
      });
      expect(res.json().savedIds).toEqual([700]);
      // A different stamp sent later does not overwrite the first one.
      await send('POST', '/api/sync/progress', rec, {
        reviews: [],
        attempts: [{ ...first, clientId: 701, kind: 'mistake', length: 1 }],
      });

      const state = (await send('GET', '/api/sync/state', rec)).json();
      const mine = state.attempts
        .filter((a: { puzzleId: string }) => a.puzzleId.startsWith('chesscom:905:'))
        .sort((a: { puzzleId: string }, b: { puzzleId: string }) =>
          a.puzzleId.localeCompare(b.puzzleId),
        );
      expect(mine).toEqual([
        {
          puzzleId: 'chesscom:905:5',
          solved: true,
          secondsTaken: 9,
          attemptedAt: at,
          moves: 2,
          kind: 'blunder',
          length: 3,
          usedHelp: true,
          puzzleRating: 1320,
        },
        {
          puzzleId: 'chesscom:905:7',
          solved: true,
          secondsTaken: 9,
          attemptedAt: at,
          moves: 2,
          kind: 'mistake',
          length: 1,
        },
      ]);
    });

    it('still refuses a new attempt on an archived puzzle even with stamps', async () => {
      const res = await send('POST', '/api/sync/progress', rec, {
        reviews: [],
        attempts: [
          {
            clientId: 900,
            puzzleId: 'chesscom:905:7',
            solved: true,
            secondsTaken: 3,
            attemptedAt: 3e12,
            kind: 'mistake',
            length: 1,
          },
        ],
      });
      expect(res.json().rejectedIds).toEqual([900]);
    });

    it('refuses new progress on an archived puzzle and tells the client not to retry', async () => {
      const carol = rec;
      await send('POST', '/api/sync/games', carol, withPlies([5, 9], true, 'carol2'));
      await send('POST', '/api/sync/games', carol, withPlies([5], true, 'carol2'));
      const before = (await t.db.select().from(puzzleAttempts)).length;
      const res = await send(
        'POST',
        '/api/sync/progress',
        carol,
        progress([9, 5], 50, 2e12, '901'),
      );
      const body = res.json();
      expect(body.rejectedIds.sort((a: number, b: number) => a - b)).toEqual([50, 150]);
      expect(body.savedIds.sort((a: number, b: number) => a - b)).toEqual([51, 151]);
      expect(body.skippedIds).toEqual([]);
      expect((await t.db.select().from(puzzleAttempts)).length).toBe(before + 1);
    });

    it('a mistake that comes back in a later analysis is active again', async () => {
      const dave = rec;
      await send('POST', '/api/sync/games', dave, withPlies([5, 9], true, 'dave2'));
      await send('POST', '/api/sync/games', dave, withPlies([5], true, 'dave2'));
      await send('POST', '/api/sync/games', dave, withPlies([5, 9], true, 'dave2'));
      const state = (await send('GET', '/api/sync/state', dave)).json();
      expect(plies(state, '902')).toEqual([5, 9]);
    });

    it('an analysis with no mistakes archives them all; older clients archive nothing', async () => {
      const fay = rec;
      await send('POST', '/api/sync/games', fay, withPlies([5, 9], true, 'fay'));
      // An older client sends no mistakesComplete: nothing is archived.
      await send('POST', '/api/sync/games', fay, withPlies([5], undefined, 'fay'));
      expect(plies((await send('GET', '/api/sync/state', fay)).json(), '903')).toEqual([5, 9]);
      await send('POST', '/api/sync/games', fay, withPlies([], true, 'fay'));
      expect(plies((await send('GET', '/api/sync/state', fay)).json(), '903')).toEqual([]);
    });

    it("one user's reanalysis never touches another user's copy of the same game", async () => {
      const gus = rec;
      const hal = bob;
      // Same Chess.com username and game for both users: separate rows per user.
      await send('POST', '/api/sync/games', gus, withPlies([5, 9], true, 'shared'));
      await send('POST', '/api/sync/games', hal, withPlies([5, 9], true, 'shared'));
      await send('POST', '/api/sync/games', gus, withPlies([5], true, 'shared'));
      const halPlies = (await send('GET', '/api/sync/state', hal))
        .json()
        .mistakes.filter((m: { gameId: string }) => m.gameId === 'chesscom:904')
        .map((m: { ply: number }) => m.ply)
        .sort((a: number, b: number) => a - b);
      expect(halPlies).toEqual([5, 9]);
      expect(plies((await send('GET', '/api/sync/state', gus)).json(), '904')).toEqual([5]);
    });
  });
});
