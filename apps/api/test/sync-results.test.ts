import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mostResults, START_RATING, type TrainingResults } from '@movetrace/core';
import { createTestApp, ORIGIN, signUp } from './helpers';

/* Drills, games won back, Lichess puzzles and ratings on every device (D-629). */

const T0 = Date.UTC(2026, 10, 10);
const SPOT = 'white|r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -';
const drill = (clean: number, lastAt: number) => ({
  clean,
  rounds: clean,
  firstAt: T0,
  lastAt,
  doneAt: null,
});
const rating = (games: number, value = 1200) => ({ ...START_RATING, rating: value, games });

let t: Awaited<ReturnType<typeof createTestApp>>;
let cookie: string;
let n = 0;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  ({ cookie } = await signUp(t.app, `results${n++}@example.com`));
});

const post = (url: string, payload: object, who = cookie) =>
  t.app.inject({ method: 'POST', url, headers: { origin: ORIGIN, cookie: who }, payload });
const send = (results: object, who = cookie) => post('/api/sync/results', results, who);
const get = async (query: string, who = cookie) =>
  (await t.app.inject({ url: `/api/sync/changes?${query}`, headers: { cookie: who } })).json();
/** What a device gets that stopped at this cursor. */
const changes = async (cursor = '', who = cookie) =>
  (await get(`results=1&cursor=${cursor}`, who)) as { results: TrainingResults; cursor: string };

describe('training results in the account', () => {
  it('come back as they were sent', async () => {
    const all = {
      drills: { [SPOT]: drill(2, T0 + 5) },
      winBacks: {
        'chesscom:7': { at: T0, clean: true },
        'chesscom:8': { at: 0, clean: true },
      },
      lichess: { abc12: { at: T0, solved: false } },
      ratings: { puzzles: rating(40), lichess: { ...rating(3, 1800), vol: 0.0599876 } },
    };
    expect((await send(all)).statusCode).toBe(204);
    expect((await changes()).results).toEqual(all);
  });

  it('are put together with what another device sent', async () => {
    await send({ drills: { [SPOT]: drill(1, T0 + 9) }, ratings: { puzzles: rating(40) } });
    await send({
      drills: { [SPOT]: drill(3, T0 + 5), 'black|another position': drill(1, T0) },
      winBacks: { 'chesscom:7': { at: T0, clean: true } },
      ratings: { puzzles: rating(2, 1900) },
    });
    expect((await changes()).results).toEqual({
      drills: {
        [SPOT]: { ...drill(1, T0 + 9), rounds: 3 },
        'black|another position': drill(1, T0),
      },
      winBacks: { 'chesscom:7': { at: T0, clean: true } },
      ratings: { puzzles: rating(40) },
    });
  });

  it('are news once, and only the kinds that changed', async () => {
    const first = { drills: { [SPOT]: drill(1, T0) }, ratings: { puzzles: rating(1) } };
    await send(first);
    const one = await changes();
    expect((await changes(one.cursor)).results).toEqual({});
    // Sent again after a lost answer, and an older rating from another device.
    await send(first);
    await send({ ratings: { puzzles: rating(0) } });
    expect((await changes(one.cursor)).results).toEqual({});
    await send({ ratings: { puzzles: rating(2) } });
    const two = await changes(one.cursor);
    expect(two.results).toEqual({ ratings: { puzzles: rating(2) } });
    expect((await changes(two.cursor)).results).toEqual({});
  });

  it('all count when two devices send at the same moment', async () => {
    const puzzle = (i: number) => ({ lichess: { [`puz${i}`]: { at: T0 + i, solved: true } } });
    await Promise.all(Array.from({ length: 8 }, (_, i) => send(puzzle(i))));
    expect(Object.keys((await changes()).results.lichess!)).toHaveLength(8);
  });

  it('are only sent to a browser that asks for them', async () => {
    await send({ ratings: { puzzles: rating(1) } });
    const old = await get('');
    expect(old.results).toBeUndefined();
    // That browser is updated later, and goes on from its cursor.
    expect((await changes(old.cursor)).results).toEqual({ ratings: { puzzles: rating(1) } });
  });

  it('do not let a clock that runs ahead win forever', async () => {
    const later = Date.now() + 86_400_000;
    await send({ lichess: { abc12: { at: later, solved: false } } });
    expect((await changes()).results.lichess!.abc12!.at).toBeLessThanOrEqual(Date.now());
    await new Promise((resolve) => setTimeout(resolve, 5));
    await send({ lichess: { abc12: { at: Date.now(), solved: true } } });
    expect((await changes()).results.lichess!.abc12!.solved).toBe(true);
  });

  it('belong to one user', async () => {
    await send({ ratings: { puzzles: rating(1) } });
    const { cookie: other } = await signUp(t.app, `other${n++}@example.com`);
    expect((await changes('', other)).results).toEqual({});
  });

  it('forget the games of a removed Chess.com account', async () => {
    const game = (id: string) => ({
      platformGameId: id,
      url: `https://www.chess.com/game/live/${id}`,
      playedAt: T0,
      timeControl: '600',
      timeClass: 'rapid',
      color: 'white',
      result: 'loss',
      opponent: 'someone',
      openingEco: null,
      analyzedAt: null,
      mistakes: [],
    });
    for (const [username, id] of [
      ['first', '7'],
      ['second', '8'],
    ] as const)
      await post('/api/sync/games', {
        account: { platform: 'chesscom', username },
        games: [game(id)],
      });
    const won = { at: T0, clean: true };
    await send({
      winBacks: { 'chesscom:7': won, 'chesscom:8': won },
      drills: { [SPOT]: drill(1, T0) },
    });
    await t.app.inject({
      method: 'DELETE',
      url: '/api/sync/accounts/first',
      headers: { origin: ORIGIN, cookie },
    });
    expect((await changes()).results).toEqual({
      winBacks: { 'chesscom:8': won },
      drills: { [SPOT]: drill(1, T0) },
    });
  });

  it('are refused when they are something else', async () => {
    const tries = (many: number) =>
      Object.fromEntries(
        Array.from({ length: many }, (_, i) => [
          `p${String(i).padStart(5, '0')}`,
          { at: T0, solved: true },
        ]),
      );
    const bad: unknown[] = [
      { drills: { [SPOT]: { ...drill(1, T0), clean: 4 } } },
      { drills: { [SPOT]: { ...drill(1, T0), lastAt: 'today' } } },
      { drills: { 'red|r1bqkbnr/pppp1ppp w': drill(1, T0) } },
      { winBacks: { 'lichess:7': { at: T0, clean: true } } },
      { winBacks: { 'chesscom:7@someone': { at: T0, clean: true } } },
      { winBacks: { 'chesscom:7': { at: -1, clean: true } } },
      { lichess: { '../../x': { at: T0, solved: true } } },
      JSON.parse('{ "lichess": { "__proto__": { "at": 1, "solved": true } } }'),
      { lichess: tries(mostResults('lichess') + 1) },
      { ratings: { puzzles: { ...rating(1), games: -1 } } },
      { ratings: { puzzles: { ...rating(1), rating: null } } },
      [],
    ];
    for (const results of bad)
      expect([results, (await send(results as object)).statusCode]).toEqual([results, 400]);
    expect((await changes()).results).toEqual({});
    expect((await send({ lichess: tries(mostResults('lichess')) })).statusCode).toBe(204);
  });
});
