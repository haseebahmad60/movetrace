import type { Game } from '@movetrace/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/data/db';
import { startAnalysis } from '../src/engine/run';
import { gamesOfKind, ofKind } from '../src/games/AnalyzeOnly';
import { analyzeNewGames } from '../src/games/import-on-open';
import { saveLatestImport } from '../src/games/latest-import';
import { setPref } from '../src/settings/prefs';

vi.mock('../src/engine/run', async (original) => ({
  ...(await original<object>()),
  startAnalysis: vi.fn(),
}));
// Tests run without browser locks.
vi.stubGlobal('navigator', {
  ...globalThis.navigator,
  locks: { request: (_: string, __: object, work: (lock: object) => unknown) => work({}) },
});

const games = (['rapid', 'blitz', 'rapid', 'daily'] as const).map((timeClass) => ({ timeClass }));

describe('which games an analysis takes (D-641)', () => {
  afterEach(() => setPref('analyzeOnly', 'all'));

  it('takes all games until one time control is chosen', () => {
    expect(ofKind(games)).toHaveLength(4);
    setPref('analyzeOnly', 'rapid');
    expect(ofKind(games)).toEqual([{ timeClass: 'rapid' }, { timeClass: 'rapid' }]);
    // A page that asks for its own kind isn't changed by the choice.
    expect(ofKind(games, 'daily')).toHaveLength(1);
  });

  it('names the kind only when there is one', () => {
    expect(gamesOfKind(1, 'all')).toBe('1 game');
    expect(gamesOfKind(1200, 'rapid')).toBe('1,200 rapid games');
  });
});

describe('the analysis that starts by itself', () => {
  it('takes only the new games of the chosen kind', async () => {
    const game = (id: string, timeClass: string, playedAt: number) =>
      ({ id, timeClass, playedAt, account: 'me', pgn: '' }) as Game;
    await db.games.bulkPut([game('a', 'rapid', 1), game('b', 'blitz', 2), game('c', 'rapid', 3)]);
    await saveLatestImport(new Set(['c']));
    setPref('analyzeOnly', 'rapid');
    await analyzeNewGames();
    setPref('analyzeOnly', 'all');
    await analyzeNewGames();
    const taken = vi.mocked(startAnalysis).mock.calls.map(([g]) => g.map((x) => x.id));
    expect(taken).toEqual([['a'], ['b', 'a']]);
  });
});
