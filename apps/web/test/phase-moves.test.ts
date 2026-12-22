import { beforeEach, expect, it } from 'vitest';
import type { Game } from '@movetrace/core';
import { db } from '../src/db';
import { loadPhaseMoves } from '../src/stats';

const FULL = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const keys = Array.from({ length: 30 }, (_, i) => `${FULL} ${i % 2 ? 'b' : 'w'} KQkq -`);

beforeEach(() => Promise.all(db.tables.map((t) => t.clear())));

it('counts moves only in analyzed games whose positions are saved (D-085)', async () => {
  const game = (id: string) => ({ id, account: 'a', color: 'white', playedAt: 1 }) as Game;
  await db.games.bulkPut(['done', 'not-analyzed', 'no-keys', 'empty-keys'].map(game));
  for (const gameId of ['done', 'no-keys', 'empty-keys'])
    await db.analyses.put({ gameId, depth: 14, positions: [], analyzedAt: 1, ms: 1 });
  await db.gameKeys.bulkPut([
    { gameId: 'done', keys },
    { gameId: 'not-analyzed', keys },
    { gameId: 'empty-keys', keys: [] },
  ]);
  expect(await loadPhaseMoves()).toEqual({
    gameIds: new Set(['done']),
    moves: { opening: 12, middlegame: 3, endgame: 0 },
  });
});
