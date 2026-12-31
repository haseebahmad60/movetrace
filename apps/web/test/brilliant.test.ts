import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pliesFromPgn, type Game, type PositionAnalysis } from '@movetrace/core';
import { db, type GameAnalysis } from '../src/data/db';
import { findBrilliant } from '../src/engine/brilliant';
import { checkBrilliant } from '../src/engine/brilliant-check';
import type { Engine } from '../src/engine/engine';
import { loadReview } from '../src/engine/review';
import { brilliantTotals, loadGameRows } from '../src/progress/stats';

/*
 * The bishop takes on f7 and the king may take it. The first moves are odd on purpose, so that
 * no opening book knows the position.
 */
const PGN = '1. h3 a6 2. e4 e5 3. Bc4 h6 4. a3 Rh7 5. Bxf7+ Kxf7 *';
const SAC = 8;
const plies = pliesFromPgn(PGN);

const game = (id: string, over: Partial<Game> = {}): Game => ({
  id,
  platform: 'chesscom',
  account: 'alice',
  platformGameId: id,
  url: 'https://www.chess.com/game/live/1',
  pgn: PGN,
  playedAt: Number(id),
  timeControl: '600',
  timeClass: 'rapid',
  color: 'white',
  result: 'win',
  opponent: 'x',
  playerRating: 1200,
  opponentRating: 1200,
  openingEco: null,
  ...over,
});

/** The engine liked the bishop move, and nothing else that was played. */
const positions: PositionAnalysis[] = [...plies, null].map((_, i) => ({
  eval: { cp: 100 },
  bestUci: i === SAC ? 'c4f7' : 'b1c3',
  pv: [i === SAC ? 'c4f7' : 'b1c3'],
}));
const analysis = (gameId: string, analyzedAt = 1): GameAnalysis => ({
  gameId,
  depth: 14,
  positions,
  analyzedAt,
  ms: 1,
  history: true,
});

/** An engine whose second-best move has this score. */
function engine(cp: number) {
  const lines = vi.fn(async () => [
    { uci: 'c4f7', eval: { cp: 100 } },
    { uci: 'd2d3', eval: { cp } },
  ]);
  return { lines, make: () => ({ lines, terminate() {} }) as unknown as Engine };
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('findBrilliant (D-645)', () => {
  const second = (cp: number) => vi.fn(async () => ({ uci: 'd2d3', eval: { cp } }));

  it('asks only about the sacrifice, and calls it brilliant when the rest is much worse', async () => {
    const ask = second(-200);
    expect(await findBrilliant(plies, positions, ask)).toMatchObject({ plies: [SAC] });
    expect(ask.mock.calls).toEqual([[SAC]]);
  });

  it('is not brilliant when another move was as good', async () => {
    expect(await findBrilliant(plies, positions, second(90))).toMatchObject({ plies: [] });
    expect(await findBrilliant(plies, positions, async () => null)).toEqual({
      plies: [],
      seconds: { [SAC]: null },
    });
  });
});

describe('checkBrilliant (D-645)', () => {
  it('looks through the games analyzed before, once', async () => {
    await db.games.bulkPut([
      game('1'),
      game('2', { color: 'black', timeClass: 'blitz' }),
      game('3'),
    ]);
    await db.analyses.bulkPut([analysis('1'), analysis('2')]);
    const e = engine(-200);
    await checkBrilliant(e.make);
    const rows = await loadGameRows();
    expect(rows.map((r) => [r.game.id, r.brilliant])).toEqual([
      ['3', null],
      ['2', { yours: [], theirs: [SAC] }],
      ['1', { yours: [SAC], theirs: [] }],
    ]);
    expect(await brilliantTotals('rapid')).toEqual({
      here: { yours: 1, theirs: 0 },
      all: { yours: 1, theirs: 1 },
    });

    e.lines.mockClear();
    await checkBrilliant(e.make);
    expect(e.lines).not.toHaveBeenCalled();
  });

  it('forgets the answer of an older analysis, and looks again', async () => {
    await db.games.put(game('1'));
    await db.analyses.put(analysis('1'));
    await checkBrilliant(engine(-200).make);
    await db.analyses.put(analysis('1', 2));
    expect((await loadGameRows())[0]!.brilliant).toBeNull();
    expect((await brilliantTotals('rapid')).all).toEqual({ yours: 0, theirs: 0 });
    await checkBrilliant(engine(90).make);
    expect(await db.brilliants.toArray()).toMatchObject([{ analyzedAt: 2, plies: [] }]);
  });

  it('says the same as the review, whichever came first', async () => {
    await db.games.bulkPut([game('1'), game('2')]);
    await db.analyses.bulkPut([analysis('1'), analysis('2')]);
    // Game 1 was reviewed: its answer counts, and no engine starts.
    const seconds = positions.map((_, i) =>
      i === SAC ? { uci: 'd2d3', eval: { cp: -200 } } : null,
    );
    await db.gameReviews.put({ gameId: '1', analyzedAt: 1, seconds });
    // Game 2 was not. Its review then takes the answer from here.
    const e = engine(-300);
    await checkBrilliant(e.make);
    expect((await db.brilliants.get('1'))!.seconds[SAC]).toEqual(seconds[SAC]);
    expect(e.lines).toHaveBeenCalledTimes(2);
    const review = await loadReview(game('2'), () => {}, {
      engines: 1,
      createWorker: () => {
        throw new Error('No search is needed');
      },
    });
    expect(review.positions[SAC]!.second).toEqual({ uci: 'd2d3', eval: { cp: -300 } });
  });

  it('goes on after an analysis that does not fit its game', async () => {
    await db.games.bulkPut([game('1'), game('2')]);
    await db.analyses.bulkPut([
      analysis('1'),
      { ...analysis('2'), positions: positions.slice(0, 3) },
    ]);
    await checkBrilliant(engine(-200).make);
    expect(await db.brilliants.orderBy('gameId').toArray()).toMatchObject([
      { gameId: '1', plies: [SAC] },
      { gameId: '2', plies: [] },
    ]);
  });
});
