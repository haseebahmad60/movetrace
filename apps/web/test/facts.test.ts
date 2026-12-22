import { beforeEach, describe, expect, it } from 'vitest';
import type { Game } from '@movetrace/core';
import { db } from '../src/db';
import { loadGameFacts } from '../src/facts';
import { replayKeys } from '../src/keys';

const PGN = '1. e4 e5 2. Nf3 *';
const game = (id: string): Game => ({
  id,
  platform: 'chesscom',
  account: 'tester',
  platformGameId: id,
  url: '',
  pgn: PGN,
  playedAt: 1,
  timeControl: '600',
  timeClass: 'rapid',
  color: 'white',
  result: 'win',
  opponent: 'x',
  playerRating: 1200,
  opponentRating: 1200,
  openingEco: null,
});
const analysis = (gameId: string, cps: number[], analyzedAt = 1) => ({
  gameId,
  depth: 14,
  positions: cps.map((cp) => ({ eval: { cp }, bestUci: 'a2a3' })),
  analyzedAt,
  ms: 1,
});

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('loadGameFacts', () => {
  it('reads analyzed games only, and says which ones it could not read', async () => {
    await db.games.bulkAdd(['a', 'b', 'c', 'd'].map(game));
    await db.analyses.bulkAdd([
      analysis('a', [0, 0, 0, 0]),
      analysis('b', [0, 0, 0, 0]), // no position keys saved
      analysis('c', [0, 0]), // too few positions
    ]);
    await db.gameKeys.bulkAdd(replayKeys([game('a'), game('c')]));
    const r = await loadGameFacts();
    expect(r.games.map((g) => g.id)).toEqual(['a']);
    expect(r).toMatchObject({ missingKeys: 1, unreadable: 1 });
    expect(r.games[0]!.moves.map((m) => m.mine)).toEqual([true, false, true]);
  });

  it('reads a game again after a new analysis', async () => {
    await db.games.add(game('a'));
    await db.gameKeys.bulkAdd(replayKeys([game('a')]));
    await db.analyses.put(analysis('a', [0, 0, 0, 0]));
    expect((await loadGameFacts()).games[0]!.moves[0]!.error).toBe(false);
    await db.analyses.put(analysis('a', [0, -500, -500, -500], 2));
    expect((await loadGameFacts()).games[0]!.moves[0]!.error).toBe(true);
  });
});
