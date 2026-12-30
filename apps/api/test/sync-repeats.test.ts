import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { PackedPosition } from '@movetrace/core';
import { repeatedPositions } from '../src/db/schema';
import { LIMITS } from '../src/limits';
import { createTestApp, ORIGIN, signUp } from './helpers';

/* The engine's answers for repeated positions, on every device (D-631). */

type Row = [string, PackedPosition];
const DEPTH = 14;
/** As many different positions as you like: the pawns count in binary. */
const key = (n: number) =>
  `${[...n.toString(2).padStart(16, '0')]
    .map((b) => (b === '1' ? 'p' : 'P'))
    .join('')
    .replace(/(.{8})(.{8})/, '4k3/$1/$2')}/8/8/8/8/4K3 w - -`;
const answer = (n: number): Row => [key(n), [n, 'e1e2 e8e7']];
const answers = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => answer(from + i));

let t: Awaited<ReturnType<typeof createTestApp>>;
let cookie: string;
let userId: string;
let n = 0;
beforeAll(async () => {
  t = await createTestApp({}, { ...LIMITS, repeatBytes: 60_000 });
});
afterAll(() => t.close());
beforeEach(async () => {
  const player = await signUp(t.app, `repeats${n++}@example.com`);
  cookie = player.cookie;
  userId = player.user.id;
});

const send = (positions: unknown, who = cookie, depth: number = DEPTH) =>
  t.app.inject({
    method: 'POST',
    url: '/api/sync/repeats',
    headers: { origin: ORIGIN, cookie: who },
    payload: { depth, positions },
  });
const get = async <T>(url: string, who = cookie) =>
  (await t.app.inject({ url, headers: { cookie: who } })).json<T>();
const read = (after = 0, who = cookie, depth: number = DEPTH) =>
  get<{ positions: Row[]; after: number }>(`/api/sync/repeats?depth=${depth}&after=${after}`, who);
const latest = async (who = cookie) =>
  (await get<{ repeats: number }>('/api/sync/changes', who)).repeats;

describe('answers for repeated positions', () => {
  it('come back as they were sent, and only once', async () => {
    expect(await latest()).toBe(0);
    const sent: Row[] = [answer(1), [key(2), ['#-3', '']], [key(3), [-40, 'e1d1']]];
    expect((await send(sent)).statusCode).toBe(204);
    const first = await read();
    expect(first.positions).toEqual(sent);
    // A sync says which upload is the last one, so a device knows that it has everything.
    expect(first.after).toBe(await latest());
    expect(await read(first.after)).toEqual({ positions: [], after: first.after });

    await send([answer(4)]);
    expect((await read(first.after)).positions).toEqual([answer(4)]);
  });

  it('come in pages of whole uploads', async () => {
    for (let i = 0; i < 6; i++) await send(answers(i * 1000, 1000));
    const one = await read();
    expect(one.positions).toHaveLength(5000);
    const two = await read(one.after);
    expect(two.positions).toEqual(answers(5000, 1000));
    expect((await read(two.after)).positions).toEqual([]);
  });

  it('are those of one depth', async () => {
    await send([answer(1)], cookie, 20);
    expect((await read()).positions).toEqual([]);
    expect((await read(0, cookie, 20)).positions).toEqual([answer(1)]);
  });

  it('belong to one player', async () => {
    await send([answer(1)]);
    const { cookie: other } = await signUp(t.app, `repeats-other${n}@example.com`);
    expect((await read(0, other)).positions).toEqual([]);
    expect(await latest(other)).toBe(0);
    expect(
      (await t.app.inject({ url: `/api/sync/repeats?depth=${DEPTH}&after=0` })).statusCode,
    ).toBe(401);
  });

  it('stop when the player has no room left, without an error', async () => {
    let uploads = 0;
    // 1,000 positions take about 10 KB, and this server keeps 60.
    for (; uploads < 12; uploads++)
      expect((await send(answers(uploads * 1000, 1000))).statusCode).toBe(204);
    const kept = await t.db
      .select()
      .from(repeatedPositions)
      .where(eq(repeatedPositions.userId, userId));
    expect(kept.length).toBeGreaterThan(2);
    expect(kept.length).toBeLessThan(uploads);
    expect(kept.reduce((sum, r) => sum + r.data.length, 0)).toBeLessThanOrEqual(60_000);
  });

  it('are gone with a removed Chess.com account, because nobody knows whose they are', async () => {
    await t.app.inject({
      method: 'POST',
      url: '/api/sync/games',
      headers: { origin: ORIGIN, cookie },
      payload: { account: { platform: 'chesscom', username: 'alice' }, games: [] },
    });
    await send([answer(1)]);
    const res = await t.app.inject({
      method: 'DELETE',
      url: '/api/sync/accounts/alice',
      headers: { origin: ORIGIN, cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(await read()).toEqual({ positions: [], after: 0 });
  });

  it.each([
    ['a position that is none', [['hello', [1, 'e2e4']]]],
    ['a position with its counters', [[`${key(1)} 0 1`, [1, 'e2e4']]]],
    ['a move that is none', [[key(1), [1, '<script>']]]],
    ['a score that is none', [[key(1), ['mate', '']]]],
    ['nothing', []],
    ['too many', answers(0, 1001)],
  ])('refuse %s', async (_what, positions) => {
    expect((await send(positions)).statusCode).toBe(400);
    expect(await latest()).toBe(0);
  });
});
