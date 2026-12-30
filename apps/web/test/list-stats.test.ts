import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '@movetrace/core';
import { db, type GameAnalysis, type StoredMistake } from '../src/data/db';
import { listStats, loadGameRows, withScores } from '../src/progress/stats';
import { scopedGamesNewestFirst } from '../src/data/scope';

const game = (id: string, over: Partial<Game> = {}): Game => ({
  id,
  platform: 'chesscom',
  account: 'alice',
  platformGameId: id,
  url: 'https://www.chess.com/game/live/1',
  pgn: '1. e4 e5 2. Nf3 Nc6 *',
  playedAt: Number(id),
  timeControl: '180',
  timeClass: 'blitz',
  color: 'white',
  result: 'win',
  opponent: 'x',
  playerRating: 1200,
  opponentRating: 1200,
  openingEco: null,
  ...over,
});

const analysis = (gameId: string, ...cps: number[]) =>
  ({
    gameId,
    depth: 14,
    positions: cps.map((cp) => ({ eval: { cp }, bestUci: null })),
    analyzedAt: 1,
    history: true,
    ms: 1,
  }) as GameAnalysis;

const mistake = (gameId: string, ply: number, kind: string) =>
  ({ id: `${gameId}:${ply}`, gameId, ply, kind, motifs: [] }) as unknown as StoredMistake;

describe('what a list of games adds up to (D-510)', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
    await db.games.bulkPut([
      game('1', { result: 'win' }),
      // White was winning before ply 2 and gave it away with that move.
      game('2', { result: 'loss' }),
      game('3', { result: 'draw', color: 'black' }),
      game('4', { result: 'win' }),
    ]);
    await db.analyses.bulkPut([
      analysis('1', 0, 0, 700, 700, 700),
      analysis('2', 0, 0, 700, -100, -100),
      analysis('3', 0, 0, 0, 0, 0),
    ]);
    await db.mistakes.bulkPut([mistake('2', 2, 'blunder'), mistake('2', 0, 'mistake')]);
  });

  it('counts results over all games, and engine numbers over the analyzed ones', async () => {
    const rows = await loadGameRows();
    expect(listStats(rows)).toMatchObject({
      games: 4,
      wins: 2,
      draws: 1,
      losses: 1,
      scorePct: 63,
      analyzed: 3,
      blundersPerGame: 0.3,
      clean: 2,
      conversion: { winning: 2, won: 1 },
    });
  });

  it('gives the accuracy of both players', async () => {
    const rows = await loadGameRows();
    const [first] = rows.filter((r) => r.game.id === '1');
    // Black's first move lost the game. White never lost anything.
    expect(first!.accuracy).toBe(100);
    expect(first!.opponentAccuracy).toBeLessThan(90);
    const second = rows.find((r) => r.game.id === '2')!;
    expect(second.accuracy).toBeLessThan(second.opponentAccuracy!);
    const s = listStats([first!, second]);
    expect(s.accuracy).toBeCloseTo((100 + second.accuracy!) / 2, 0);
  });

  it('knows the move that let a win slip, and never says so about a won game', async () => {
    const rows = await loadGameRows();
    const slips = Object.fromEntries(rows.map((r) => [r.game.id, [r.wasWinning, r.slipPly]]));
    expect(slips).toEqual({
      1: [true, null],
      2: [true, 2],
      3: [false, null],
      4: [false, null],
    });
  });

  it('reads an analysis once, and again when it changed (D-532)', async () => {
    const games = await scopedGamesNewestFirst();
    await withScores(games);
    const read = vi.spyOn(db.Table.prototype, 'bulkGet');
    const asked = () => read.mock.calls.splice(0).flatMap(([ids]) => ids);
    await withScores(games);
    expect(asked()).toEqual([]);

    // Game 4 gets an analysis, and game 1 a new one where Black's first move is fine.
    await db.analyses.bulkPut([
      { ...analysis('4', 0, 0, 0, 0, 0), analyzedAt: 2 },
      { ...analysis('1', 0, 0, 0, 0, 0), analyzedAt: 2 },
    ]);
    await db.mistakes.put(mistake('4', 2, 'missed_win'));
    const rows = await withScores(games);
    expect(asked().sort()).toEqual(['1', '4']);
    expect(rows.find((r) => r.game.id === '1')).toMatchObject({ opponentAccuracy: 100 });
    expect(rows.find((r) => r.game.id === '4')).toMatchObject({
      analyzed: true,
      accuracy: 100,
      blunders: 0,
      mistakes: 1,
    });
    read.mockRestore();
  });

  it('has no numbers for an empty list, and no engine numbers without an analysis', async () => {
    expect(listStats([])).toMatchObject({ scorePct: null, accuracy: null, blundersPerGame: null });
    const rows = await loadGameRows();
    const waiting = rows.filter((r) => r.game.id === '4');
    expect(listStats(waiting)).toMatchObject({ scorePct: 100, analyzed: 0, accuracy: null });
  });
});
