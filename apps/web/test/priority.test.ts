import { beforeEach, describe, expect, it } from 'vitest';
import {
  findMistakes,
  pliesFromPgn,
  positionKey,
  structureKey,
  type Game,
  type PositionAnalysis,
} from '@movetrace/core';
import { db } from '../src/data/db';
import { setKeysWorkerFactory, type KeysWorker } from '../src/dejavu/dejavu';
import { replayKeys } from '../src/data/keys';
import { loadCarryOver, loadPlan, loadWeek } from '../src/home/priority';
import { doneToday, isWeakness, planHref } from '../src/home/plan';
import { planText } from '../src/home/plan-text';

/** Deja vu replays games in a worker; here it runs in-process. */
setKeysWorkerFactory(() => {
  const w: KeysWorker = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage: (games: { id: string; pgn: string }[]) =>
      setTimeout(() => w.onmessage?.({ data: replayKeys(games) } as MessageEvent), 0),
    terminate: () => {},
  };
  return w;
});

const DAY = 86_400_000;
const NOW = new Date(2026, 5, 20, 12).getTime();
/** 4. Nxe5 loses to Qg5 (ply 6), 4. Nxd4 is good. */
const TRAP = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 *';
/** Another slip on move 4, in another opening. */
const OTHER = '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. g4 Nxg4 5. e4 dxe4 *';
const GOOD = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxd4 exd4 5. O-O d6 *';

/** Adds one analyzed game a day, the last one yesterday. `equal`: the opponent errs as much. */
async function addGames(pgns: string[], equal: boolean) {
  for (const [i, pgn] of pgns.entries()) {
    const game: Game = {
      id: `g${i}`,
      platform: 'chesscom',
      account: 'tester',
      platformGameId: `g${i}`,
      url: '',
      pgn,
      playedAt: NOW - (pgns.length - i) * DAY,
      timeControl: '600',
      timeClass: 'rapid',
      color: 'white',
      result: 'win',
      opponent: 'x',
      playerRating: 1200,
      opponentRating: 1200,
      openingEco: null,
    };
    const plies = pliesFromPgn(pgn);
    const positions: PositionAnalysis[] = Array.from({ length: plies.length + 1 }, (_, p) => ({
      eval: { cp: p < 4 ? 0 : p < 7 ? (equal ? 600 : 0) : pgn === GOOD ? 600 : equal ? 0 : -600 },
      bestUci: p === 6 && pgn !== OTHER ? 'f3d4' : p % 2 ? 'a7a6' : 'a2a3',
    }));
    await db.games.add(game);
    await db.analyses.add({ gameId: game.id, depth: 14, positions, analyzedAt: 1, ms: 1 });
    await db.mistakes.bulkAdd(
      findMistakes(game.id, plies, positions, 'white').map((m) => ({
        ...m,
        id: `${m.gameId}:${m.ply}`,
        positionKey: positionKey(m.fenBefore),
        structureKey: structureKey(m.fenBefore),
      })),
    );
  }
}
const tries = (gameId: string, count: number, attemptedAt: number) =>
  db.attempts.bulkAdd(
    Array.from({ length: count }, (_, i) => ({
      puzzleId: `${gameId}:6`,
      solved: true,
      secondsTaken: 5,
      attemptedAt: attemptedAt + i,
    })),
  );

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('loadPlan (D-251)', () => {
  it('has nothing to say without games', async () => {
    expect(await loadPlan(NOW)).toBeNull();
  });

  it('picks the repeated mistake when the opponents err as much', async () => {
    await addGames([...Array<string>(12).fill(GOOD), ...Array<string>(12).fill(TRAP)], true);
    const plan = (await loadPlan(NOW))!;
    expect(isWeakness(plan)).toBe(false);
    expect(planText(plan)).toMatchObject({ title: 'Stop playing Nxe5 here', action: 'Drill it' });
    expect(planText(plan).evidence).toContain('12 times');
    expect(planHref(plan)).toContain('dejavu?drill=');
  });

  it('picks the weakness when the opponents do it far less, and stops after a day of it', async () => {
    // Two different slips: together they cost more than either one alone.
    await addGames(
      Array.from({ length: 24 }, (_, i) => (i % 2 ? OTHER : TRAP)),
      false,
    );
    const plan = (await loadPlan(NOW))!;
    if (!isWeakness(plan)) throw new Error('expected a weakness');
    expect(plan.since).toBeNull();
    expect(planHref(plan)).toContain('session=focus');
    expect(planText(plan).basis).toContain('24 games');
    expect(doneToday(plan)).toBe(false);

    await tries('g2', 10, NOW - 1000);
    const later = (await loadPlan(NOW))!;
    expect(isWeakness(later) && later.since).toBe(NOW - 1000);
    expect(doneToday(later)).toBe(true);
    expect(planText(later).trend).toContain('10 times');
  });
});

describe('loadWeek (D-252)', () => {
  it('tells the last seven days and the mistakes that came back', async () => {
    await addGames([TRAP, TRAP, ...Array<string>(8).fill(GOOD)], true);
    await tries('g0', 2, NOW - DAY);
    const { summary } = await loadWeek(NOW);
    expect(summary.games).toBe(6);
    expect(summary.before.games).toBe(4);
    expect(summary.solved).toBe(2);
    expect(summary.right.length).toBe(1);
    expect(summary.wrong).toEqual([]);
  });
});

describe('loadCarryOver (D-253)', () => {
  it('splits later games by whether the position was practiced in between', async () => {
    await addGames([TRAP, TRAP, TRAP, GOOD, GOOD, TRAP], true);
    // Between game 3 and game 4.
    await tries('g0', 1, NOW - 3.5 * DAY);
    const c = await loadCarryOver();
    expect(c.without).toEqual({ games: 2, right: 0 });
    expect(c.after).toEqual({ games: 3, right: 2 });
    expect(c.verdict).toBeNull();
  });
});
