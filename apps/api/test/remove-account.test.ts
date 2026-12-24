import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { chessAccounts, games, mistakes, puzzleAttempts, puzzleReviews } from '../src/db/schema';
import { createTestApp, ORIGIN, signUp } from './helpers';

/* Removing a Chess.com account: its games go, the attempts at its puzzles stay (D-342). */

const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
const T0 = Date.UTC(2026, 10, 10);

const mistake = (ply: number) => ({
  ply,
  fenBefore: FEN,
  playedUci: 'a2a3',
  playedSan: 'a3',
  bestUci: 'h5f7',
  winBefore: 100,
  winAfter: 50,
  kind: 'missed_win',
  phase: 'opening',
  clockSeconds: 300,
  positionKey: FEN.split(' ').slice(0, 4).join(' '),
  structureKey: '8/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/8',
  motifs: ['missed_mate'],
});

const upload = (username: string, ids: string[]) => ({
  account: { platform: 'chesscom', username },
  games: ids.map((id) => ({
    platformGameId: id,
    url: `https://www.chess.com/game/live/${id}`,
    playedAt: T0,
    timeControl: '600',
    timeClass: 'rapid',
    color: 'white',
    result: 'draw',
    opponent: 'someone',
    openingEco: null,
    analyzedAt: T0,
    mistakes: [mistake(6), mistake(8)],
    mistakesComplete: true,
  })),
});

const attempt = (puzzleId: string, attemptedAt = T0) => ({
  puzzleId,
  solved: true,
  secondsTaken: 9,
  attemptedAt,
  kind: 'missed_win',
  length: 1,
});
const review = (puzzleId: string) => ({
  puzzleId,
  dueAt: T0,
  intervalDays: 1,
  ease: 2.5,
  successStreak: 1,
  retired: false,
});

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

describe('DELETE /api/sync/accounts/:username', () => {
  let player: string;
  let n = 0;
  beforeEach(async () => {
    player = (await signUp(t.app, `remove${n++}@example.com`)).cookie;
  });

  const send = async (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
    const res = await t.app.inject({
      method,
      url,
      headers: { origin: ORIGIN, cookie: player },
      ...(payload && { payload }),
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const remove = (username: string) =>
    send('DELETE', `/api/sync/accounts/${encodeURIComponent(username)}`);
  const restore = () => send('GET', '/api/sync/changes');

  it('requires a login', async () => {
    const res = await t.app.inject({
      method: 'DELETE',
      url: '/api/sync/accounts/anna',
      headers: { origin: ORIGIN },
    });
    expect(res.statusCode).toBe(401);
  });

  it('deletes the games and puzzles of that account only', async () => {
    await send('POST', '/api/sync/games', upload('anna', ['a1', 'a2']));
    await send('POST', '/api/sync/games', upload('ben', ['b1']));
    const { games: gone } = await remove('Anna');
    expect(gone).toHaveLength(2);
    expect(gone).toContainEqual({ platformGameId: 'a1', color: 'white' });

    const left = await restore();
    expect(left.accounts).toEqual([{ platform: 'chesscom', username: 'ben' }]);
    expect(left.mistakes.map((m: { gameId: string }) => m.gameId)).toEqual([
      'chesscom:b1',
      'chesscom:b1',
    ]);
    const accounts = await t.db.select().from(chessAccounts);
    expect(accounts.some((a) => a.username === 'anna')).toBe(false);
    expect((await t.db.select().from(games)).some((g) => g.platformGameId === 'a1')).toBe(false);
  });

  it('keeps the attempts, with only the rows they need', async () => {
    await send('POST', '/api/sync/games', upload('carl', ['c1', 'c2']));
    await send('POST', '/api/sync/progress', {
      reviews: [review('chesscom:c1:6')],
      attempts: [attempt('chesscom:c1:6')],
    });
    await remove('carl');

    const left = await restore();
    expect(left).toMatchObject({ accounts: [], mistakes: [], reviews: [] });
    // A new device counts the same level and streak.
    expect(left.attempts).toEqual([attempt('chesscom:c1:6')]);
    const kept = await t.db.select().from(games);
    expect(kept.map((g) => g.platformGameId)).toContain('c1');
    expect(kept.map((g) => g.platformGameId)).not.toContain('c2');
    const [practiced] = kept.filter((g) => g.platformGameId === 'c1');
    const rows = (await t.db.select().from(mistakes)).filter((m) => m.gameId === practiced!.id);
    expect(rows.map((m) => m.ply)).toEqual([6]);
  });

  it('comes back with its schedule when it is uploaded again', async () => {
    await send('POST', '/api/sync/games', upload('dora', ['d1']));
    await send('POST', '/api/sync/progress', {
      reviews: [review('chesscom:d1:6')],
      attempts: [attempt('chesscom:d1:6')],
    });
    await remove('dora');
    await send('POST', '/api/sync/games', upload('dora', ['d1']));

    const back = await restore();
    expect(back.accounts).toEqual([{ platform: 'chesscom', username: 'dora' }]);
    expect(back.mistakes.map((m: { ply: number }) => m.ply).sort()).toEqual([6, 8]);
    expect(back.reviews).toHaveLength(1);
    expect(back.attempts).toHaveLength(1);
  });

  it("never touches another user's account of the same name", async () => {
    await send('POST', '/api/sync/games', upload('emma', ['e1']));
    await send('POST', '/api/sync/progress', { reviews: [], attempts: [attempt('chesscom:e1:6')] });
    const before = await t.db.select().from(puzzleAttempts);
    const reviews = await t.db.select().from(puzzleReviews);

    player = (await signUp(t.app, 'other@example.com')).cookie;
    expect(await remove('emma')).toEqual({ games: [] });
    expect(await t.db.select().from(puzzleAttempts)).toHaveLength(before.length);
    expect(await t.db.select().from(puzzleReviews)).toHaveLength(reviews.length);
    const accounts = await t.db.select().from(chessAccounts);
    expect(accounts.filter((a) => a.username === 'emma')).toHaveLength(1);
  });
});
