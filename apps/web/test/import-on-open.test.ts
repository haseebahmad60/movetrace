import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromChessCom, type ChessComGame, type Game } from '@movetrace/core';
import { db } from '../src/db';
import { startAnalysis } from '../src/engine/run';
import { ASK_AGAIN_MS, importOnOpen } from '../src/import-on-open';
import { setPref } from '../src/prefs';

vi.mock('../src/engine/run', () => ({ startAnalysis: vi.fn() }));

/* New games by themselves when the app opens (D-346). */

const BASE = 'https://api.chess.com/pub/player/tester/games';
const NOW = Date.UTC(2026, 10, 10, 12);

const game = (id: number, playedAt: number): ChessComGame => ({
  url: `https://www.chess.com/game/live/${id}`,
  pgn: '1. e4 e5 *',
  time_control: '600',
  end_time: playedAt / 1000,
  time_class: 'rapid',
  rules: 'chess',
  white: { username: 'Tester', rating: 1200, result: 'win' },
  black: { username: 'other', rating: 1200, result: 'resigned' },
});

let played: ChessComGame[];
let asked: number;
/** Another tab holds the lock. */
let busy: boolean;
const lastImport = (ms: number) =>
  db.accounts.update('chesscom:tester', { lastImportedAt: NOW - ms });
const analyzed = () =>
  vi.mocked(startAnalysis).mock.calls.map(([games]) => games.map((g: Game) => g.platformGameId));

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  });
  busy = false;
  vi.stubGlobal('navigator', {
    onLine: true,
    locks: {
      request: (_name: string, _options: object, fn: (lock: object | null) => unknown) =>
        fn(busy ? null : {}),
    },
  });
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  played = [game(1, NOW - 9 * 86_400_000)];
  vi.stubGlobal('fetch', async (url: string) => {
    asked++;
    return url === `${BASE}/archives`
      ? Response.json({ archives: [`${BASE}/2026/11`] })
      : Response.json({ games: played });
  });
  // Imported an hour ago, and two games played since.
  await db.accounts.put({
    id: 'chesscom:tester',
    platform: 'chesscom',
    username: 'tester',
    lastImportedAt: NOW - ASK_AGAIN_MS,
  });
  await db.games.put(fromChessCom(played[0]!, 'tester')!);
  played.push(game(2, NOW - 7_200_000), game(3, NOW - 3_600_000));
  asked = 0;
  vi.mocked(startAnalysis).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('when the app opens', () => {
  it('does nothing unless the player chose it', async () => {
    await importOnOpen();
    expect(asked).toBe(0);
    expect(await db.games.count()).toBe(1);
  });

  it('gets the new games, and analyzes only when asked to', async () => {
    setPref('onOpen', 'import');
    await importOnOpen();
    expect(await db.games.count()).toBe(3);
    expect(analyzed()).toEqual([]);
  });

  it('analyzes the new games, newest first', async () => {
    setPref('onOpen', 'analyze');
    await importOnOpen();
    expect(analyzed()).toEqual([['3', '2']]);
  });

  it('starts no analysis when there is nothing new', async () => {
    setPref('onOpen', 'analyze');
    played.length = 1;
    await importOnOpen();
    expect(asked).toBeGreaterThan(0);
    expect(analyzed()).toEqual([]);
  });

  it.each([
    ['it asked less than an hour ago', () => lastImport(ASK_AGAIN_MS - 1)],
    ['another tab is at it', async () => void (busy = true)],
    ['there is no internet', async () => void Object.assign(navigator, { onLine: false })],
    ['the account was never imported here', () => db.games.clear()],
    [
      'only the sample games are here',
      () => db.accounts.update('chesscom:tester', { sample: true }),
    ],
  ])('leaves Chess.com alone when %s', async (_why, change) => {
    setPref('onOpen', 'import');
    await change();
    await importOnOpen();
    expect(asked).toBe(0);
  });
});
