import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChessComGame, TimeClass } from '@movetrace/core';
import { db } from '../src/data/db';
import { importMessage } from '../src/games/import-run';
import { importAccount, importNewest, ownAccounts } from '../src/games/importer';

const BASE = 'https://api.chess.com/pub/player/tester/games';
const at = (iso: string) => Date.parse(`${iso}T12:00:00Z`);

function game(id: number, day: string, timeClass: TimeClass = 'rapid'): ChessComGame {
  return {
    url: `https://www.chess.com/game/live/${id}`,
    pgn: '1. e4 e5 *',
    time_control: '600',
    end_time: at(day) / 1000,
    time_class: timeClass,
    rules: 'chess',
    white: { username: 'Tester', rating: 1200, result: 'win' },
    black: { username: 'other', rating: 1200, result: 'resigned' },
  };
}

/** Chess.com's months ("2026/11"), and which month URLs were asked for. */
let months: Record<string, ChessComGame[]>;
let asked: string[];
/** This month answers 404, like a connection that breaks halfway. */
let broken: string | null;

const ids = async () => ((await db.games.toCollection().primaryKeys()) as string[]).sort();
const account = () => db.accounts.get('chesscom:tester');

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  months = {
    '2025/01': [game(1, '2025-01-05'), game(2, '2025-01-06', 'daily')],
    '2026/10': [game(3, '2026-10-05'), game(4, '2026-10-06', 'blitz')],
    '2026/11': [game(5, '2026-11-05')],
  };
  asked = [];
  broken = null;
  vi.useFakeTimers({ toFake: ['Date'], now: at('2026-11-10') });
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === `${BASE}/archives`)
      return Response.json({ archives: Object.keys(months).map((m) => `${BASE}/${m}`) });
    const month = url.slice(BASE.length + 1);
    asked.push(month);
    if (month === broken) return new Response('', { status: 404 });
    return Response.json({ games: months[month] });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the message after an import (D-196)', () => {
  it('says how many games came', () => {
    expect(importMessage(1, { username: 'tester', timeClasses: ['rapid'] })).toBe(
      'Done. 1 new game from tester.',
    );
  });

  it('says which time controls were left out when nothing came', () => {
    expect(importMessage(0, { username: 'tester', timeClasses: ['rapid'] })).toBe(
      'No new rapid games from tester. Tick more time controls to look for other games.',
    );
    expect(
      importMessage(0, { username: 'tester', timeClasses: ['blitz', 'rapid'], from: new Date() }),
    ).toContain('No new blitz or rapid games from tester in these dates.');
  });

  it('does not talk about time controls when all were asked for', () => {
    expect(importMessage(0, { username: 'tester', timeClasses: [] })).toMatch(/^No new games\./);
  });
});

describe('import all (D-087)', () => {
  it('takes every time control from every month', async () => {
    expect(await importAccount({ username: 'Tester', timeClasses: [] })).toBe(5);
    expect(Object.keys((await account())!.importedUntil!).sort()).toEqual([
      'blitz',
      'bullet',
      'daily',
      'rapid',
    ]);
  });
});

describe('import newest (D-087)', () => {
  it('asks only for the months since the last import and adds only new games', async () => {
    await importAccount({ username: 'tester', timeClasses: [] });
    asked = [];
    vi.setSystemTime(at('2026-12-20'));
    // Game 6 was played before the last import, but Chess.com published it later.
    months['2026/11']!.push(game(6, '2026-11-09'));
    months['2026/12'] = [game(7, '2026-12-19', 'blitz')];
    expect(await importNewest('tester')).toBe(2);
    expect(asked).toEqual(['2026/12', '2026/11']);
    expect(await importNewest('tester')).toBe(0);
  });

  it('adds every time control, also when only rapid was imported before (D-400)', async () => {
    await importAccount({ username: 'tester', timeClasses: ['rapid'] });
    asked = [];
    months['2026/11']!.push(
      game(8, '2026-11-09', 'bullet'),
      game(9, '2026-11-09'),
      game(10, '2026-11-09', 'blitz'),
      game(11, '2026-11-09', 'daily'),
    );
    expect(await importNewest('tester')).toBe(4);
    expect(await ids()).toEqual(
      expect.arrayContaining(['chesscom:8', 'chesscom:9', 'chesscom:10', 'chesscom:11']),
    );
    // Still only the month of the last import. Older blitz games come with "Import all games".
    expect(asked).toEqual(['2026/11']);
    expect(await ids()).not.toContain('chesscom:4');
  });

  it('leaves no gap when a new time control stops halfway (D-400)', async () => {
    await importAccount({ username: 'tester', timeClasses: ['rapid'] });
    vi.setSystemTime(at('2026-12-20'));
    months['2026/11']!.push(game(8, '2026-11-20', 'blitz'));
    months['2026/12'] = [game(9, '2026-12-19', 'blitz')];
    broken = '2026/11';
    await expect(importNewest('tester')).rejects.toThrow('404');
    broken = null;
    expect(await importNewest('tester')).toBe(1);
    expect(await ids()).toContain('chesscom:8');
  });

  it('works for an account imported before the dates were kept', async () => {
    await importAccount({ username: 'tester', timeClasses: ['rapid'] });
    await db.accounts.put({
      id: 'chesscom:tester',
      platform: 'chesscom',
      username: 'tester',
      lastImportedAt: at('2026-11-06'),
    });
    asked = [];
    months['2026/12'] = [game(7, '2026-12-01')];
    expect(await importNewest('tester')).toBe(1);
    expect(asked).toEqual(['2026/12', '2026/11']);
  });

  it('finishes a first import that stopped halfway', async () => {
    broken = '2025/01';
    await expect(importAccount({ username: 'tester', timeClasses: ['rapid'] })).rejects.toThrow();
    expect((await account())!.lastImportedAt).toBeNull();
    broken = null;
    // Game 1, and the blitz and daily games that the first import had left out.
    expect(await importNewest('tester')).toBe(3);
    expect(await ids()).toContain('chesscom:1');
  });

  it('leaves no gap when the import before it stopped halfway', async () => {
    await importAccount({ username: 'tester', timeClasses: ['rapid'] });
    // An account from before the dates were kept: the hardest case.
    await db.accounts.update('chesscom:tester', { importedUntil: undefined });
    vi.setSystemTime(at('2027-01-10'));
    months['2026/12'] = [game(7, '2026-12-19')];
    months['2027/01'] = [game(8, '2027-01-05')];
    broken = '2026/12';
    await expect(importNewest('tester')).rejects.toThrow('404');
    expect(await ids()).toContain('chesscom:8');
    broken = null;
    // January is here already, but December is still missing.
    expect(await importNewest('tester')).toBe(1);
    expect(await ids()).toContain('chesscom:7');
  });

  it('leaves no gap after an import of a later date range', async () => {
    await importAccount({
      username: 'tester',
      timeClasses: ['rapid'],
      to: new Date(at('2026-10-31')),
    });
    vi.setSystemTime(at('2026-12-20'));
    months['2026/12'] = [game(7, '2026-12-19')];
    const from = new Date(at('2026-12-01'));
    expect(await importAccount({ username: 'tester', timeClasses: ['rapid'], from })).toBe(1);
    // Game 5, and the blitz game from October.
    expect(await importNewest('tester')).toBe(2);
    expect(await ids()).toContain('chesscom:5');
  });

  it('brings everything when the account has no games here', async () => {
    await db.accounts.put({
      id: 'chesscom:tester',
      platform: 'chesscom',
      username: 'tester',
      lastImportedAt: null,
    });
    expect(await importNewest('tester')).toBe(5);
  });
});

describe('the remembered username', () => {
  it('is the account imported last, never the sample one', async () => {
    const row = (username: string, lastImportedAt: number, sample?: boolean) => ({
      id: `chesscom:${username}`,
      platform: 'chesscom' as const,
      username,
      lastImportedAt,
      sample,
    });
    await db.accounts.bulkPut([row('old', 1), row('new', 2), row('developer', 3, true)]);
    expect((await ownAccounts()).map((a) => a.username)).toEqual(['new', 'old']);
  });

  it('counts the sample account as yours once you import it yourself', async () => {
    await db.accounts.put({
      id: 'chesscom:tester',
      platform: 'chesscom',
      username: 'tester',
      lastImportedAt: 1,
      sample: true,
    });
    await importAccount({ username: 'tester', timeClasses: [] });
    expect(await ownAccounts()).toHaveLength(1);
  });
});
