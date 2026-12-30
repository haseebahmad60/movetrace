import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { LIMITS } from '../src/limits';
import { createTestApp, ORIGIN, signUp } from './helpers';

/* The engine's results on every device (D-612). */

const T0 = Date.UTC(2026, 10, 10);
const analysis = (cp = 30) => ({
  depth: 14,
  history: true,
  positions: [
    [cp, 'e2e4 e7e5 g1f3'],
    ['#-3', 'e7e8q'],
    [0, '', 'repetition'],
  ],
});

const game = (id: string, more: object = {}) => ({
  platformGameId: id,
  url: `https://www.chess.com/game/live/${id}`,
  playedAt: T0,
  timeControl: '600',
  timeClass: 'rapid',
  color: 'black',
  result: 'loss',
  opponent: 'someone',
  openingEco: null,
  analyzedAt: T0,
  mistakes: [],
  mistakesComplete: true,
  analysis: analysis(),
  ...more,
});

let t: Awaited<ReturnType<typeof createTestApp>>;
let cookie: string;
let n = 0;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  ({ cookie } = await signUp(t.app, `analyses${n++}@example.com`));
});

const send = (games: object[], who = cookie, app = t.app) =>
  app.inject({
    method: 'POST',
    url: '/api/sync/games',
    headers: { origin: ORIGIN, cookie: who },
    payload: { account: { platform: 'chesscom', username: 'tester' }, games },
  });
const get = (url: string, who = cookie) => t.app.inject({ url, headers: { cookie: who } });
const fetchThem = async (ids: string, who = cookie) =>
  (await get(`/api/sync/analyses?games=${ids}`, who)).json().analyses;
const changes = async (query = '') => (await get(`/api/sync/changes?analyses=1${query}`)).json();

describe('engine results in the account', () => {
  it('come back as they were sent', async () => {
    expect((await send([game('1'), game('2')])).statusCode).toBe(200);
    // Games of one upload come in any order.
    const { analyses } = await changes();
    expect(analyses).toHaveLength(2);
    expect(analyses).toEqual(
      expect.arrayContaining([
        { account: 'tester', platformGameId: '1', analyzedAt: T0 },
        { account: 'tester', platformGameId: '2', analyzedAt: T0 },
      ]),
    );
    expect(await fetchThem('2,99')).toEqual([
      { account: 'tester', platformGameId: '2', analyzedAt: T0, ...analysis() },
    ]);
  });

  it('are listed once, in pages, and again after a new analysis', async () => {
    await send(['1', '2', '3'].map((id) => game(id)));
    const first = await changes('&limit=2&count=1');
    expect(first).toMatchObject({ more: true, total: 3 });
    expect(first.analyses).toHaveLength(2);
    const second = await changes(`&limit=2&cursor=${first.cursor}`);
    expect(second.analyses).toHaveLength(1);
    // The same once more is no news. A new analysis is.
    await send([game('1'), game('2', { analyzedAt: T0 + 1, analysis: analysis(99) })]);
    const third = await changes(`&cursor=${second.cursor}`);
    expect(third.analyses).toEqual([
      { account: 'tester', platformGameId: '2', analyzedAt: T0 + 1 },
    ]);
    expect((await fetchThem('2'))[0].positions[0][0]).toBe(99);
  });

  it('are only sent to a browser that asks for them', async () => {
    await send([game('1')]);
    const old = (await get('/api/sync/changes')).json();
    expect(old.analyses).toBeUndefined();
    // That browser is updated later, and goes on from its cursor.
    expect((await changes(`&cursor=${old.cursor}`)).analyses).toHaveLength(1);
  });

  it('go when their mistakes are replaced without them', async () => {
    await send([game('1'), game('2'), game('3')]);
    // An older version of the app: the same analysis once more, and a newer one.
    await send([
      game('1', { analysis: undefined }),
      game('2', { analysis: undefined, analyzedAt: T0 + 1 }),
    ]);
    // An older analysis changes nothing.
    await send([game('3', { analyzedAt: T0 - 1, analysis: analysis(5) })]);
    const left = await fetchThem('1,2,3');
    expect(left.map((a: { platformGameId: string }) => a.platformGameId).sort()).toEqual([
      '1',
      '3',
    ]);
    expect(left.every((a: { analyzedAt: number }) => a.analyzedAt === T0)).toBe(true);
  });

  it('stay when a browser sends the game without any analysis', async () => {
    await send([game('1')]);
    await send([game('1', { analyzedAt: null, analysis: undefined, mistakesComplete: false })]);
    expect(await fetchThem('1')).toHaveLength(1);
  });

  it('belong to one user, and go with the Chess.com account', async () => {
    await send([game('1')]);
    const { cookie: other } = await signUp(t.app, `other${n++}@example.com`);
    expect(await fetchThem('1', other)).toEqual([]);
    await t.app.inject({
      method: 'DELETE',
      url: '/api/sync/accounts/tester',
      headers: { origin: ORIGIN, cookie },
    });
    expect(await fetchThem('1')).toEqual([]);
  });

  it('are refused when they are not engine results', async () => {
    const bad = [
      { ...analysis(), positions: [[30, '<script>']] },
      { ...analysis(), positions: [[30, 'e2e4 ']] },
      { ...analysis(), positions: [['#x', '']] },
      { ...analysis(), positions: [[1.5, '']] },
      { ...analysis(), positions: [] },
      { ...analysis(), positions: Array.from({ length: 1201 }, () => [0, '']) },
    ];
    for (const a of bad) expect((await send([game('1', { analysis: a })])).statusCode).toBe(400);
    expect((await get('/api/sync/analyses')).statusCode).toBe(400);
    const many = Array.from({ length: 101 }, (_, i) => i).join(',');
    expect((await get(`/api/sync/analyses?games=${many}`)).statusCode).toBe(400);
  });

  it('are left out when there is no more room, and the mistakes are still saved', async () => {
    const config = loadConfig({ DATABASE_URL: 'unused' });
    for (const limits of [
      { ...LIMITS, analysisBytes: 100 },
      { ...LIMITS, databaseBytes: 1 },
    ]) {
      const small = await buildApp({ db: t.db, config, limits });
      const id = String(limits.analysisBytes);
      const res = await send([game(`${id}1`), game(`${id}2`)], cookie, small);
      expect(res.json().saved.games).toBe(2);
      expect(await fetchThem(`${id}1,${id}2`)).toHaveLength(limits.databaseBytes === 1 ? 0 : 1);
      await small.close();
    }
  });
});
