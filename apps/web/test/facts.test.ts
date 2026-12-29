import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '@movetrace/core';
import { db } from '../src/data/db';
import { loadGameFacts, tagTactics } from '../src/progress/facts';
import { replayKeys } from '../src/data/keys';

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

  it('reads an analysis once, until it changes or gets its tactics (D-532)', async () => {
    const ids = ['n1', 'n2'];
    await db.games.bulkAdd(ids.map(game));
    await db.gameKeys.bulkAdd(replayKeys(ids.map(game)));
    await db.analyses.bulkAdd(ids.map((id) => analysis(id, [0, -500, -500, -500])));
    const read = vi.spyOn(db.Table.prototype, 'bulkGet');
    // Each game's position keys, and then its analysis.
    const asked = () => [...new Set(read.mock.calls.splice(0).flatMap(([keys]) => keys))];
    await loadGameFacts();
    expect(asked()).toEqual(ids);
    await loadGameFacts();
    expect(asked()).toEqual([]);

    await tagTactics(['n1']);
    expect((await loadGameFacts()).games.map((g) => g.tagged)).toEqual([true, false]);
    expect(asked()).toEqual(['n1']);
    await db.analyses.put(analysis('n2', [0, 0, 0, 0], 2));
    expect((await loadGameFacts()).games.map((g) => g.moves[0]!.error)).toEqual([true, false]);
    expect(asked()).toEqual(['n2']);
    read.mockRestore();
  });
});

describe('tagTactics (D-250)', () => {
  it('names the tactics once, and again after a new analysis', async () => {
    await db.games.bulkAdd(Array.from({ length: 3 }, (_, i) => game(`g${i}`)));
    await db.gameKeys.bulkAdd(replayKeys([game('g0'), game('g1'), game('g2')]));
    await db.analyses.bulkAdd(['g0', 'g1', 'g2'].map((id) => analysis(id, [0, -500, -500, -500])));
    const before = await loadGameFacts();
    expect(before.untagged.sort()).toEqual(['g0', 'g1', 'g2']);
    await tagTactics(before.untagged);
    const after = await loadGameFacts();
    expect(after.untagged).toEqual([]);
    expect(after.games.every((g) => g.tagged)).toBe(true);
    // The position keys are still there.
    expect((await db.gameKeys.get('g0'))!.keys).toHaveLength(3);

    await db.analyses.put(analysis('g1', [0, 0, 0, 0], 2));
    expect((await loadGameFacts()).untagged).toEqual(['g1']);
  });

  it('names them again when they were saved by older rules (D-500)', async () => {
    await db.games.add(game('old'));
    await db.gameKeys.bulkAdd(replayKeys([game('old')]));
    await db.analyses.add(analysis('old', [0, -500, -500, -500]));
    await db.gameKeys.update('old', { tactics: { analyzedAt: 1, byPly: { 0: ['pin'] } } });
    expect((await loadGameFacts()).untagged).toEqual(['old']);
    await tagTactics(['old']);
    const after = await loadGameFacts();
    expect(after.untagged).toEqual([]);
    // e4 took nothing, so its label did not have to be found again.
    expect(after.games[0]!.moves[0]!.motifs).toEqual(['pin']);
  });

  it('does not bring back a game deleted meanwhile', async () => {
    await tagTactics(['gone']);
    expect(await db.gameKeys.count()).toBe(0);
  });
});
