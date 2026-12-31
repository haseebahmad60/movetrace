import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SPOT_DEFAULTS, type Game } from '@movetrace/core';
import { keepAnswer, lastAnswer } from '../src/data/answers';
import { db } from '../src/data/db';
import { JOBS } from '../src/data/heavy-jobs';
import { replayKeys } from '../src/data/keys';
import { forgetScopeAccount, setScopeAccount } from '../src/data/scope';
import { resetDejaVuCache, setKeysWorkerFactory, type KeysWorker } from '../src/dejavu/dejavu';
import { lastLists } from '../src/dejavu/dejavu-load';

/** The Blackburne Shilling trap: 4. Nxe5 loses to Qg5. */
const TRAP = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 *';
const game = (n: number, more: Partial<Game> = {}): Game => ({
  id: `chesscom:${n}`,
  platform: 'chesscom',
  platformGameId: String(n),
  account: 'tester',
  url: `https://www.chess.com/game/live/${n}`,
  pgn: TRAP,
  playedAt: n * 86_400_000,
  timeClass: 'rapid',
  timeControl: '600',
  color: 'white',
  result: 'loss',
  opponent: 'someone',
  playerRating: 1200,
  opponentRating: 1200,
  openingEco: null,
  ...more,
});

let restore: () => void;
beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  resetDejaVuCache();
  restore = setKeysWorkerFactory(() => {
    const w: KeysWorker = {
      onmessage: null,
      onerror: null,
      onmessageerror: null,
      postMessage: (games) =>
        setTimeout(() => w.onmessage?.({ data: replayKeys(games) } as MessageEvent), 0),
      terminate: () => {},
    };
    return w;
  });
  const games = [game(1), game(2), game(3, { timeClass: 'blitz' })];
  await db.games.bulkPut(games);
  await db.analyses.bulkPut(
    games.map((g) => ({
      gameId: g.id,
      depth: 14,
      positions: Array.from({ length: 11 }, (_, i) => ({
        eval: { cp: i > 6 ? -250 : 30 },
        bestUci: i === 6 ? 'f3d4' : null,
      })),
      analyzedAt: 1,
      ms: 1,
    })),
  );
});
afterEach(() => {
  restore();
  forgetScopeAccount();
});

describe('the last answers of the big sums (D-620)', () => {
  it('are there on the next visit, for the same account and the same release', async () => {
    expect(await lastAnswer('sessions')).toBeUndefined();
    const sessions = await JOBS.sessions();
    await keepAnswer('sessions', [], sessions);
    expect(await lastAnswer('sessions')).toEqual(sessions);

    setScopeAccount('another');
    expect(await lastAnswer('sessions')).toBeUndefined();
    setScopeAccount('');
    expect(await lastAnswer('sessions')).toEqual(sessions);

    // Another release may expect another shape.
    await db.answers.toCollection().modify({ release: 'older' });
    expect(await lastAnswer('sessions')).toBeUndefined();
  });

  it('are not kept for jobs that are quick, or too big to read', async () => {
    await keepAnswer('stats', [], []);
    await keepAnswer('openings', [], {});
    expect(await db.answers.count()).toBe(0);
  });

  it("don't show the week of another day", async () => {
    await keepAnswer('week', [], await JOBS.week());
    const day = 86_400_000;
    expect(await lastAnswer('week')).toBeDefined();
    expect(await lastAnswer('week', Date.now() + day)).toBeUndefined();
  });

  it('answer Deja vu without filters, and a drill of a mistake that is listed', async () => {
    const ask = { filter: {}, minGames: SPOT_DEFAULTS.minGames };
    const lists = await JOBS.dejaVu(ask);
    await keepAnswer('dejaVu', [ask], lists);
    expect(await lastLists(ask)).toEqual(lists);
    // The page writes a filter that is not set as undefined.
    expect(await lastLists({ ...ask, filter: { color: undefined }, drill: undefined })).toEqual(
      lists,
    );
    expect(await lastLists({ ...ask, filter: { color: 'white' } })).toBeUndefined();

    const spot = lists.all.positions[0]!.lead;
    expect((await lastLists({ ...ask, drill: spot.key }))?.linked).toEqual(spot);
    expect(await lastLists({ ...ask, drill: 'white|not listed' })).toBeUndefined();

    // Lists for a filter don't take the place of the first ones.
    const black = { ...ask, filter: { color: 'black' as const } };
    await keepAnswer('dejaVu', [black], await JOBS.dejaVu(black));
    expect(await lastLists(ask)).toEqual(lists);
  });
});

describe('the Openings overview from the worker (D-621)', () => {
  it('has every time control, and says how the last mistake was reached', async () => {
    const { games, sides } = await JOBS.openingOverview();
    expect(games).toBe(3);
    expect(Object.keys(sides).sort()).toEqual(['all', 'blitz', 'rapid']);
    expect(sides.all!.white.repertoire[0]!.moves[0]).toMatchObject({ san: 'e4', games: 3 });
    expect(sides.blitz!.white.repertoire[0]!.moves[0]).toMatchObject({ san: 'e4', games: 1 });
    expect(sides.all!.black.repertoire).toEqual([]);

    const mistakes = await JOBS.openingMistakes();
    const [worst] = mistakes.all!;
    expect(worst!.last).toMatchObject({ gameId: 'chesscom:3', ply: 6, san: 'Nxe5' });
    expect(worst!.line).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4']);
    // Twice in rapid games is a habit there. Once in blitz is not.
    expect(mistakes.rapid![0]!.last.gameId).toBe('chesscom:2');
    expect(mistakes.blitz).toEqual([]);
  });
});
