import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { games, mistakes, puzzleReviews } from '../src/db/schema';
import { createTestApp, ORIGIN, signUp } from './helpers';

/*
 * Reading the account a page at a time (D-260), and reviews changed on two devices (D-261).
 */

const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
const LAPTOP = '11111111-1111-4111-8111-111111111111';
const PHONE = '22222222-2222-4222-8222-222222222222';
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 10);

const mistake = (ply: number) => ({
  ply,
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
  motifs: ['fork', 'hanging_piece'],
});

const game = (id: string, plies: number[]) => ({
  platformGameId: id,
  url: `https://www.chess.com/game/live/${id}`,
  playedAt: T0,
  timeControl: '600',
  timeClass: 'rapid',
  color: 'black',
  result: 'loss',
  opponent: 'Opponent1',
  openingEco: 'C50',
  analyzedAt: T0,
  mistakes: plies.map(mistake),
  mistakesComplete: true,
});

const review = (puzzleId: string, successStreak: number, more: object = {}) => ({
  clientId: 1,
  puzzleId,
  dueAt: T0 + successStreak * DAY,
  intervalDays: successStreak,
  ease: 2.5,
  successStreak,
  retired: successStreak >= 4,
  ...more,
});

const attempt = (puzzleId: string, attemptedAt: number) => ({
  puzzleId,
  solved: true,
  secondsTaken: 9,
  attemptedAt,
});

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const send = async (method: 'GET' | 'POST', url: string, cookie: string, payload?: object) => {
  const res = await t.app.inject({
    method,
    url,
    headers: { origin: ORIGIN, cookie },
    ...(payload && { payload }),
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
const upload = (cookie: string, ...games: object[]) =>
  send('POST', '/api/sync/games', cookie, {
    account: { platform: 'chesscom', username: 'someone' },
    games,
  });
const practice = (cookie: string, body: object) =>
  send('POST', '/api/sync/progress', cookie, { reviews: [], attempts: [], ...body });

type Page = {
  mistakes: { account: string; gameId: string; ply: number; motifs: string[] }[];
  reviews: { puzzleId: string; successStreak: number; revision: number }[];
  attempts: { puzzleId: string; attemptedAt: number }[];
  cursor: string;
  more: boolean;
  total?: number;
};
const changes = (cookie: string, query: Record<string, string>): Promise<Page> =>
  send('GET', `/api/sync/changes?${new URLSearchParams(query)}`, cookie);

async function readAll(cookie: string, limit: string, cursor?: string) {
  const pages: Page[] = [];
  for (let more = true; more;) {
    const page = await changes(cookie, { limit, ...(cursor && { cursor }) });
    pages.push(page);
    ({ cursor, more } = page);
    expect(pages.length).toBeLessThan(50);
  }
  return {
    pages,
    mistakes: pages.flatMap((p) => p.mistakes),
    reviews: pages.flatMap((p) => p.reviews),
    attempts: pages.flatMap((p) => p.attempts),
    cursor: cursor!,
  };
}

describe('reading changes in pages (D-260)', () => {
  let alice: string;
  let bob: string;
  const id = (ply: number) => `chesscom:1:${ply}`;

  beforeAll(async () => {
    alice = (await signUp(t.app, 'alice@example.com')).cookie;
    bob = (await signUp(t.app, 'bob@example.com')).cookie;
    await upload(alice, game('1', [1, 3, 5, 7, 9]), game('2', [2, 4]));
    await practice(alice, {
      device: LAPTOP,
      reviews: [review(id(1), 1), review(id(3), 2), review(id(5), 1)],
      attempts: [1, 2, 3, 4, 5, 6].map((n) => attempt(id(1), T0 + n)),
    });
    await upload(bob, game('1', [1]));
  });

  it('needs a login', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/sync/changes' });
    expect(res.statusCode).toBe(401);
  });

  it('gives every row exactly once, whatever the page size', async () => {
    for (const limit of ['1', '2', '3', '7', '1000']) {
      const all = await readAll(alice, limit);
      const ids = all.mistakes.map((m) => `${m.gameId}:${m.ply}`);
      expect(ids).toHaveLength(7);
      expect(new Set(ids).size).toBe(7);
      expect(new Set(all.reviews.map((r) => r.puzzleId))).toEqual(new Set([id(1), id(3), id(5)]));
      expect(all.reviews).toHaveLength(3);
      expect(all.attempts.map((a) => a.attemptedAt - T0).sort()).toEqual([1, 2, 3, 4, 5, 6]);
      expect(all.mistakes[0]!.motifs.sort()).toEqual(['fork', 'hanging_piece']);
    }
  });

  it("says which of the player's accounts a mistake is from (D-361)", async () => {
    const { cookie } = await signUp(t.app, 'two-names@example.com');
    await upload(cookie, game('1', [1]));
    await send('POST', '/api/sync/games', cookie, {
      account: { platform: 'chesscom', username: 'Practice' },
      games: [game('2', [3])],
    });
    const { mistakes } = await changes(cookie, { limit: '10' });
    expect(mistakes.map((m) => [m.gameId, m.account])).toEqual([
      ['chesscom:1', 'someone'],
      ['chesscom:2', 'practice'],
    ]);
  });

  it('sends all mistakes before the first review or attempt', async () => {
    const { pages } = await readAll(alice, '3');
    const lastMistake = pages.findLastIndex((p) => p.mistakes.length > 0);
    const firstProgress = pages.findIndex((p) => p.reviews.length + p.attempts.length > 0);
    expect(firstProgress).toBeGreaterThanOrEqual(lastMistake);
  });

  it('says how many rows are left from where the reader is', async () => {
    const first = await changes(alice, { limit: '3', count: '1' });
    expect(first.total).toBe(7 + 3 + 6);
    const second = await changes(alice, { limit: '3', count: '1', cursor: first.cursor });
    expect(second.total).toBe(4 + 3 + 6);
  });

  it('afterwards gives only what is new', async () => {
    const { cursor } = await readAll(alice, '1000');
    const none = await readAll(alice, '1000', cursor);
    expect([none.mistakes, none.reviews, none.attempts]).toEqual([[], [], []]);

    await upload(alice, game('3', [6]));
    await practice(alice, { device: PHONE, attempts: [attempt(id(3), T0 + 99)] });
    const news = await readAll(alice, '1000', none.cursor);
    expect(news.mistakes.map((m) => m.gameId)).toEqual(['chesscom:3']);
    expect(news.reviews).toEqual([]);
    expect(news.attempts).toHaveLength(1);
  });

  it("never shows another user's rows, and starts over with another user's cursor", async () => {
    const { cursor } = await readAll(alice, '1000');
    const mine = await readAll(bob, '1000', cursor);
    expect(mine.mistakes).toHaveLength(1);
    expect(mine.reviews).toEqual([]);
    const broken = await readAll(bob, '1000', 'not-a-cursor');
    expect(broken.mistakes).toHaveLength(1);
  });

  it('uploads at the same moment all arrive, each with its own revision', async () => {
    const { cookie } = await signUp(t.app, 'parallel@example.com');
    await upload(cookie, game('1', [1, 3, 5, 7]));
    const results = await Promise.all(
      [1, 3, 5, 7].map((ply) =>
        practice(cookie, { device: LAPTOP, reviews: [review(id(ply), 1)] }),
      ),
    );
    expect(new Set(results.map((r) => r.reviews[0].revision)).size).toBe(4);
    expect((await readAll(cookie, '1')).reviews).toHaveLength(4);
  });
});

describe('a review changed on two devices (D-261)', () => {
  const P = 'chesscom:1:1';
  let user: string;
  let base: number;
  const sync = async (device: string, state: object) =>
    (await practice(user, { device, reviews: [state] })).reviews[0] as {
      revision: number;
      state?: { successStreak: number };
    };
  const stored = async () => (await readAll(user, '1000')).reviews[0]!;

  /** Both devices have streak 2, as the server does. */
  let n = 0;
  async function bothInStep() {
    // Sign-ups are limited per address, so all cases share one account and reset the review.
    if (n++ === 0) {
      user = (await signUp(t.app, 'two@example.com')).cookie;
      await upload(user, game('1', [1]));
    } else {
      const now = await stored();
      base = (await sync(LAPTOP, review(P, 2, { baseRevision: now.revision }))).revision;
      return;
    }
    base = (await sync(LAPTOP, review(P, 2))).revision;
  }

  it('takes a state built on the version the server has', async () => {
    await bothInStep();
    const r = await sync(PHONE, review(P, 3, { baseRevision: base }));
    expect(r.state).toBeUndefined();
    expect(r.revision).toBeGreaterThan(base);
    expect((await stored()).successStreak).toBe(3);
  });

  it('a miss on one device is kept, whichever device syncs first and whatever its clock says', async () => {
    for (const missFirst of [true, false])
      for (const wrongClock of [Date.UTC(2020, 0, 1), Date.UTC(2035, 0, 1)]) {
        await bothInStep();
        const miss = review(P, 0, { baseRevision: base, updatedAt: wrongClock });
        const solve = review(P, 3, { baseRevision: base, updatedAt: T0 });
        if (missFirst) {
          await sync(LAPTOP, miss);
          // The phone hears that the server kept another state than the one it sent.
          expect((await sync(PHONE, solve)).state!.successStreak).toBe(0);
        } else {
          await sync(PHONE, solve);
          await sync(LAPTOP, miss);
        }
        expect((await stored()).successStreak).toBe(0);
      }
  });

  it("does not hold a device's own upload against it when the answer got lost", async () => {
    await bothInStep();
    await sync(PHONE, review(P, 3, { baseRevision: base }));
    // The phone never got the answer, solved it again, and still names the old version.
    const r = await sync(PHONE, review(P, 4, { baseRevision: base }));
    expect(r.state).toBeUndefined();
    expect((await stored()).successStreak).toBe(4);
  });

  it('a merged state belongs to no device, so a lost answer cannot undo the merge', async () => {
    await bothInStep();
    await sync(LAPTOP, review(P, 0, { baseRevision: base }));
    await sync(PHONE, review(P, 3, { baseRevision: base }));
    await sync(PHONE, review(P, 3, { baseRevision: base }));
    expect((await stored()).successStreak).toBe(0);
  });
});

describe('a game analyzed on two devices (D-273)', () => {
  let ann: string;
  let n = 100;
  let id: string;
  beforeAll(async () => {
    ann = (await signUp(t.app, 'ann@example.com')).cookie;
  });
  beforeEach(() => {
    id = String(n++);
  });
  const at = (analyzedAt: number | null, plies: number[], more: object = {}) => ({
    ...game(id, plies),
    analyzedAt,
    ...more,
  });
  const stored = async () =>
    (await readAll(ann, '500')).mistakes.filter((m) => m.gameId === `chesscom:${id}`);
  const plies = async () => (await stored()).map((m) => m.ply).sort((a, b) => a - b);

  it('an older analysis that arrives late changes nothing, and gets the newer one back', async () => {
    await upload(ann, at(T0 + 2, [3, 5]));
    const late = await upload(ann, at(T0 + 1, [5, 7]));
    expect(late.saved).toEqual({ games: 0, mistakes: 0, archived: 0 });
    expect(late.newer).toMatchObject([{ platformGameId: id, analyzedAt: T0 + 2 }]);
    expect(late.newer[0].mistakes.map((m: { ply: number }) => m.ply).sort()).toEqual([3, 5]);
    expect(await plies()).toEqual([3, 5]);
  });

  it('the same two in order: the newer one wins too', async () => {
    await upload(ann, at(T0 + 1, [5, 7]));
    expect((await upload(ann, at(T0 + 2, [3, 5]))).newer).toEqual([]);
    expect(await plies()).toEqual([3, 5]);
  });

  it('a device clock in the future does not lock the game', async () => {
    await upload(ann, at(Date.now() + 365 * DAY, [3]));
    expect((await upload(ann, at(Date.now() + 1000, [5]))).newer).toEqual([]);
    expect(await plies()).toEqual([5]);
  });

  it('without an analysis it only adds what is missing', async () => {
    await upload(ann, at(T0, [3]));
    const changed = { ...mistake(3), winAfter: 20 };
    await upload(ann, at(null, [], { mistakes: [changed, mistake(9)], mistakesComplete: false }));
    expect(await plies()).toEqual([3, 9]);
    expect(await stored()).toContainEqual(expect.objectContaining({ ply: 3, winAfter: 0 }));
    // And the time of the analysis is still known.
    expect((await upload(ann, at(T0 - 1, [1]))).newer).toHaveLength(1);
  });

  it('a backup that replaced the game still counts, without an analysis', async () => {
    await upload(ann, at(T0, [3]));
    await upload(ann, at(null, [9]));
    expect(await plies()).toEqual([9]);
  });

  it('tells other devices what was dropped, if they ask for it', async () => {
    await upload(ann, at(T0, [3, 5]));
    const { cursor } = await readAll(ann, '500');
    await upload(ann, at(T0 + 5, [5]));
    const asked = await changes(ann, { limit: '500', cursor, archived: '1', count: '1' });
    expect(asked.mistakes.map((m) => [m.ply, 'archived' in m]).sort()).toEqual([
      [3, true],
      [5, false],
    ]);
    expect(asked.mistakes[0]).toMatchObject({ analyzedAt: T0 + 5 });
    expect(asked.total).toBe(2);
    // An open tab with older code gets what it always got.
    const old = await changes(ann, { limit: '500', cursor });
    expect(old.mistakes.map((m) => m.ply)).toEqual([5]);
    expect(old.mistakes[0]).not.toHaveProperty('analyzedAt');
    // A new browser has nothing to take away.
    const fresh = await changes(ann, { limit: '500', archived: '1' });
    expect(fresh.mistakes.some((m) => 'archived' in m)).toBe(false);
  });

  it('keeps the clock before the move, and an older client does not erase it (D-271)', async () => {
    await upload(ann, at(T0, [], { mistakes: [{ ...mistake(3), clockBefore: 600 }] }));
    await upload(ann, at(T0 + 1, [3]));
    expect(await stored()).toMatchObject([{ clockSeconds: 580, clockBefore: 600 }]);
  });

  it('keeps how many moves are right, also when a device does not know it (D-614)', async () => {
    await upload(ann, at(T0, [], { mistakes: [{ ...mistake(3), goodMoves: 4 }, mistake(5)] }));
    await upload(ann, at(T0 + 1, [3, 5]));
    const counted = (await stored()).map((m) => ('goodMoves' in m ? m.goodMoves : 'unknown'));
    expect(counted.sort()).toEqual([4, 'unknown']);
    const more = at(T0 + 2, [], { mistakes: [{ ...mistake(3), goodMoves: 5 }] });
    const refused = await t.app.inject({
      method: 'POST',
      url: '/api/sync/games',
      headers: { origin: ORIGIN, cookie: ann },
      payload: { account: { platform: 'chesscom', username: 'ann' }, games: [more] },
    });
    expect(refused.statusCode).toBe(400);
  });

  it('keeps the engine lines, and drops them when a newer analysis has none (D-278)', async () => {
    const lines = { bestLine: ['g7g6', 'h5e5'], refutationLine: ['h5f7'], drawnBy: 'repetition' };
    await upload(ann, at(T0, [], { mistakes: [{ ...mistake(3), ...lines }] }));
    expect(await stored()).toMatchObject([lines]);
    await upload(ann, at(T0 + 1, [3]));
    const [m] = await stored();
    for (const k of Object.keys(lines)) expect(m).not.toHaveProperty(k);
    const bad = { ...at(T0 + 2, []), mistakes: [{ ...mistake(3), bestLine: ['not a move'] }] };
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/sync/games',
      headers: { origin: ORIGIN, cookie: ann },
      payload: { account: { platform: 'chesscom', username: 'someone' }, games: [bad] },
    });
    expect(res.statusCode).toBe(400);
  });

  it('progress goes to the player who made the move, also with a stray copy (D-272)', async () => {
    const white = FEN;
    const row = (fenBefore: string) => ({ mistakes: [{ ...mistake(4), fenBefore }] });
    const as = (username: string, g: object) =>
      send('POST', '/api/sync/games', ann, {
        account: { platform: 'chesscom', username },
        games: [g],
      });
    // The owner is White. The other player's game got a copy of the same mistake, first or last.
    for (const order of [
      ['white', 'black'],
      ['black', 'white'],
    ] as const) {
      id = String(n++);
      for (const color of order) await as(`${color}-player`, at(T0, [], { ...row(white), color }));
      await practice(ann, { reviews: [review(`chesscom:${id}:4`, 1)] });
      const rows = await t.db
        .select({ color: games.color, fen: mistakes.fenBefore })
        .from(puzzleReviews)
        .innerJoin(mistakes, eq(mistakes.id, puzzleReviews.mistakeId))
        .innerJoin(games, eq(games.id, mistakes.gameId))
        .where(eq(games.platformGameId, id));
      expect(rows).toEqual([{ color: 'white', fen: white }]);
    }
  });
});
