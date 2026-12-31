import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromChessCom, type ChessComGame, type Game } from '@movetrace/core';
import { db, type GameAnalysis } from '../src/data/db';
import { BATCH, startAnalysis } from '../src/engine/run';
import { ASK_AGAIN_MS, importOnOpen, watchOpening } from '../src/games/import-on-open';
import { importRunning, startImportNewest } from '../src/games/import-run';
import { setPref } from '../src/settings/prefs';

vi.mock(import('../src/engine/run'), async (original) => ({
  ...(await original()),
  startAnalysis: vi.fn(),
}));

/* New games by themselves when the app opens (D-346, D-527). */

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
      // The last argument is the work. The options before it can be left out.
      request: (...args: unknown[]) =>
        (args.at(-1) as (lock: object | null) => unknown)(busy ? null : {}),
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

  it('goes on with the new games that were not analyzed yet when the tab closed', async () => {
    setPref('onOpen', 'import');
    await importOnOpen();
    await db.analyses.put({ gameId: 'chesscom:3' } as GameAnalysis);
    setPref('onOpen', 'analyze');
    asked = 0;
    await importOnOpen();
    expect(asked).toBe(0);
    expect(analyzed()).toEqual([['2']]);
  });

  it(`takes the newest ${BATCH} after a long break, and not the others next time`, async () => {
    setPref('onOpen', 'analyze');
    for (let i = 0; i < BATCH; i++) played.push(game(100 + i, NOW - 60_000 * (BATCH - i)));
    await importOnOpen();
    expect(await db.games.count()).toBe(BATCH + 3);
    const first = analyzed()[0]!;
    expect(first).toHaveLength(BATCH);
    expect([first[0], first.at(-1)]).toEqual([String(99 + BATCH), '100']);

    const ids = (await db.games.toArray())
      .filter((g) => first.includes(g.platformGameId))
      .map((g) => g.id);
    await db.analyses.bulkPut(ids.map((gameId) => ({ gameId }) as GameAnalysis));
    await importOnOpen();
    expect(analyzed()[1]).toEqual([]);
  });

  it('looks again when the player comes back to the tab after an hour', async () => {
    const tab = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('document', tab);
    const change = (visibilityState: string, at: number) => {
      vi.setSystemTime(at);
      Object.assign(tab, { visibilityState }).dispatchEvent(new Event('visibilitychange'));
    };
    // Not vi.waitFor, because that moves the clock.
    const imported = async (at: number) => {
      const last = async () => (await db.accounts.get('chesscom:tester'))?.lastImportedAt;
      while ((await last()) !== at || importRunning()) await new Promise((r) => setTimeout(r, 10));
    };
    setPref('onOpen', 'import');
    watchOpening();
    await imported(NOW);

    asked = 0;
    change('visible', NOW + ASK_AGAIN_MS - 1);
    change('hidden', NOW + ASK_AGAIN_MS);
    await new Promise((r) => setTimeout(r, 50));
    expect(asked).toBe(0);
    change('visible', NOW + ASK_AGAIN_MS);
    await imported(NOW + ASK_AGAIN_MS);
    expect(asked).toBeGreaterThan(0);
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

describe('an import by hand', () => {
  it('runs once when the button is pressed twice', async () => {
    const presses = [startImportNewest(['tester']), startImportNewest(['tester'])];
    expect(importRunning()).toBe(true);
    expect(await Promise.all(presses)).toEqual([2, null]);
  });
});
