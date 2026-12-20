import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Game } from '@movetrace/core';
import { db, type StoredMistake } from '../src/db';
import { scopedGames, scopedMistakes, setScopeAccount } from '../src/scope';
import { loadOverview } from '../src/stats';

const game = (id: string, account: string, playedAt: number): Game => ({
  id,
  platform: 'chesscom',
  account,
  platformGameId: id.split(':')[1]!,
  url: 'https://www.chess.com/game/live/1',
  pgn: '1. e4 e5 *',
  playedAt,
  timeControl: '180',
  timeClass: 'blitz',
  color: 'white',
  result: 'win',
  opponent: 'x',
  playerRating: 1200,
  opponentRating: 1200,
  openingEco: null,
});

const mistake = (gameId: string): StoredMistake =>
  ({ id: `${gameId}:3`, gameId, ply: 3, kind: 'blunder', motifs: [] }) as unknown as StoredMistake;

describe('account filter (D-078)', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
    await db.games.bulkPut([game('chesscom:1', 'alice', 1), game('chesscom:2', 'bob', 2)]);
    await db.mistakes.bulkPut([
      mistake('chesscom:1'),
      mistake('chesscom:2'),
      mistake('chesscom:9'),
    ]);
  });
  afterEach(() => setScopeAccount(''));

  it('shows everything when no account is chosen', async () => {
    expect((await scopedGames()).map((g) => g.id).sort()).toEqual(['chesscom:1', 'chesscom:2']);
    expect(await scopedMistakes()).toHaveLength(3);
  });

  it("keeps one account's games and mistakes apart from the other's", async () => {
    setScopeAccount('Bob');
    expect((await scopedGames()).map((g) => g.id)).toEqual(['chesscom:2']);
    // A mistake whose game is not here (restored from the server) has no known account.
    expect((await scopedMistakes()).map((m) => m.gameId)).toEqual(['chesscom:2']);
    const o = await loadOverview();
    expect(o.games).toBe(1);
    expect(o.mistakesTotal).toBe(1);
  });
});
