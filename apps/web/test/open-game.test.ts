import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '@movetrace/core';

const run = vi.hoisted(() => ({
  importIdle: vi.fn(async () => undefined as void),
  startImportNewest: vi.fn(async (_names: string[]): Promise<number | null> => 0),
}));
vi.mock('../src/games/import-run', () => run);

import { db } from '../src/data/db';
import { setScopeAccount } from '../src/data/scope';
import { findGame } from '../src/games/open-game';
import { hrefForShared } from '../src/games/shared';

const game = (id: string, account = 'me') => ({ id, account, playedAt: 1 }) as Game;
const account = (username: string, lastImportedAt: number | null, sample?: boolean) =>
  db.accounts.put({
    id: `chesscom:${username}`,
    platform: 'chesscom',
    username,
    lastImportedAt,
    sample,
  });

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  setScopeAccount('');
  vi.clearAllMocks();
});

describe('a shared game (D-613)', () => {
  it('leads to the game, or to a page that shows the text', () => {
    expect(hrefForShared('Look: https://www.chess.com/game/live/7')).toBe('#/open?game=7');
    expect(hrefForShared(' hello ')).toBe('#/open?text=hello');
  });

  it('opens a game that is here without asking Chess.com', async () => {
    await db.games.bulkAdd([game('chesscom:7'), game('chesscom:70')]);
    expect(await findGame('7')).toMatchObject({ status: 'found', game: { id: 'chesscom:7' } });
    expect(run.startImportNewest).not.toHaveBeenCalled();
  });

  it('takes the view of the account that is shown', async () => {
    await db.games.bulkAdd([game('chesscom:7'), game('chesscom:7@alt', 'alt')]);
    setScopeAccount('alt');
    expect(await findGame('7')).toMatchObject({ game: { id: 'chesscom:7@alt' } });
  });

  it('waits for an import that already runs', async () => {
    run.importIdle.mockImplementationOnce(
      async () => void (await db.games.add(game('chesscom:7'))),
    );
    expect(await findGame('7')).toMatchObject({ status: 'found' });
    expect(run.startImportNewest).not.toHaveBeenCalled();
  });

  it('imports the newest games of the own accounts that were imported before', async () => {
    await account('me', 1);
    await account('restored', null);
    await account('demo', 1, true);
    run.startImportNewest.mockImplementationOnce(async () => {
      await db.games.add(game('chesscom:7'));
      return 1;
    });
    expect(await findGame('7')).toMatchObject({ status: 'found' });
    expect(run.startImportNewest).toHaveBeenCalledWith(['me']);
  });

  it('says why there is no game', async () => {
    expect(await findGame('7')).toEqual({ status: 'no-account' });
    await account('me', 1);
    expect(await findGame('7')).toEqual({ status: 'missing', names: ['me'] });
    run.startImportNewest.mockResolvedValueOnce(null);
    expect(await findGame('7')).toEqual({ status: 'failed' });
  });
});
