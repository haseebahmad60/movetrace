import { beforeEach, describe, expect, it } from 'vitest';
import type { Game } from '@movetrace/core';
import { db, type StoredMistake } from '../src/db';
import { loadClockReport, loadRecurring } from '../src/reports';

function game(id: string, playedAt: number, pgn: string): Game {
  return {
    id,
    platform: 'chesscom',
    account: 'tester',
    platformGameId: id.split(':')[1]!,
    url: 'https://www.chess.com/game/live/1',
    pgn,
    playedAt,
    timeControl: '180',
    timeClass: 'blitz',
    color: 'white',
    result: 'loss',
    opponent: 'x',
    playerRating: 1200,
    opponentRating: 1200,
    openingEco: null,
  };
}

const mistake = (gameId: string, ply: number, clockSeconds: number | null): StoredMistake =>
  ({
    id: `${gameId}:${ply}`,
    gameId,
    ply,
    kind: 'blunder',
    phase: 'opening',
    clockSeconds,
    motifs: ['fork'],
    positionKey: `p${ply}`,
    structureKey: `s${ply}`,
  }) as unknown as StoredMistake;

const CLOCKS = '1. e4 {[%clk 0:00:08]} e5 {[%clk 0:02:00]} 2. Nf3 {[%clk 0:00:05]} *';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('reports read analyzed games only', () => {
  it('builds the clock report from the PGN clocks of analyzed games', async () => {
    await db.games.bulkAdd([game('chesscom:1', 1, CLOCKS), game('chesscom:2', 2, CLOCKS)]);
    await db.analyses.add({ gameId: 'chesscom:1', depth: 12, positions: [], analyzedAt: 1, ms: 1 });
    await db.mistakes.bulkAdd([mistake('chesscom:1', 2, 5), mistake('chesscom:2', 0, 8)]);
    const r = await loadClockReport();
    expect(r.analyzed).toBe(1);
    // Move 1 began with 3:00 and left 0:08. Only move 2 began in time trouble (D-271).
    expect(r.all.lt10).toMatchObject({ moves: 1, errors: 1, blunders: 1, rate: 100 });
    expect(r.all.gt60).toMatchObject({ moves: 1, errors: 0 });
    expect(r.byTimeClass.blitz.lt10.moves).toBe(1);
  });

  it('keeps readings on their moves when a clock comment is missing (D-072)', async () => {
    // White's move 2 has no comment; the old reader moved 0:00:05 onto it and 0:02:00 off.
    const gap =
      '1. e4 {[%clk 0:01:30]} 1... e5 {[%clk 0:02:00]} 2. Nf3 2... Nc6 {[%clk 0:01:50]} 3. Bc4 {[%clk 0:00:05]} *';
    await db.games.add(game('chesscom:1', 1, gap));
    await db.analyses.add({ gameId: 'chesscom:1', depth: 12, positions: [], analyzedAt: 1, ms: 1 });
    await db.mistakes.bulkAdd([mistake('chesscom:1', 4, 5), mistake('chesscom:1', 2, null)]);
    const r = await loadClockReport();
    // Move 2 began with 1:30. Nobody knows what move 3 began with.
    expect(r.all.lt10).toMatchObject({ moves: 0, errors: 0 });
    expect(r.all.gt60).toMatchObject({ moves: 2, errors: 1 });
    expect(r.movesWithoutClock).toBe(1);
    expect(r.errorsWithoutClock).toBe(1);
  });

  it('feeds the recurring card from analyzed games, mistakes and attempts', async () => {
    await db.games.bulkAdd([game('chesscom:1', 1, CLOCKS)]);
    await db.analyses.add({ gameId: 'chesscom:1', depth: 12, positions: [], analyzedAt: 1, ms: 1 });
    await db.mistakes.add(mistake('chesscom:1', 2, 5));
    const r = await loadRecurring();
    expect(r.recentGames).toBe(1);
    expect(r.motifs).toMatchObject([{ motif: 'fork', recentCount: 1, practicedBefore: 0 }]);
  });
});
