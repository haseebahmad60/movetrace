import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LINE_LENGTH, type PositionAnalysis } from '@movetrace/core';
import { db } from '../src/data/db';
import { loadDemo } from '../src/games/demo';
import {
  DEMO_ACCOUNT,
  DEMO_ID,
  packPosition,
  unpackPosition,
  type DemoFile,
} from '../src/games/demo-file';
import { ownAccounts } from '../src/games/importer';
import { sessionChoices } from '../src/puzzles/puzzle-queue';
import { removeAccount } from '../src/settings/remove-data';
import {
  queueEverything,
  queueSync,
  resetSyncForTests,
  setSignedIn,
  syncNow,
} from '../src/account/sync';

const text = readFileSync(new URL('../public/sample/demo.json', import.meta.url), 'utf8');
const file = JSON.parse(text) as DemoFile;

/** Requests to the API, and what was in them. */
let calls: { url: string; body: string }[] = [];

/** Only the first games: the rules are the same for all of them. */
const FEW = 12;

beforeEach(async () => {
  await db.delete();
  await db.open();
  resetSyncForTests();
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (url === '/sample/demo.json')
        return Promise.resolve(Response.json({ ...file, games: file.games.slice(0, FEW) }));
      calls.push({ url, body: String(init?.body ?? '') });
      return Promise.resolve(
        Response.json({ saved: 0, skipped: 0, savedIds: [], accounts: [], more: false }),
      );
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('the demo file (D-570)', () => {
  it('has 150 games and names nobody', () => {
    expect(file.games).toHaveLength(150);
    for (const g of file.games) {
      const names = [...g.pgn.matchAll(/\[(?:White|Black) "([^"]*)"\]/g)].map((m) => m[1]);
      expect(names).toContain(DEMO_ACCOUNT);
      expect(names).toContain(g.opponent);
      expect(g.opponent).toMatch(/^Opponent \d+$/);
      expect(g.pgn).not.toMatch(/lichess|UTCDate|\[Site/i);
    }
  });

  it('packs a position without losing anything', () => {
    const line = ['e2e4', 'e7e5'];
    const positions: PositionAnalysis[] = [
      { eval: { cp: -31 }, bestUci: 'e2e4', pv: line },
      { eval: { mate: -3 }, bestUci: 'e2e4', pv: line },
      { eval: { mate: 0 }, bestUci: null, pv: [] },
      { eval: { cp: 0 }, bestUci: null, pv: [], draw: 'repetition' },
    ];
    expect(positions.map((p) => unpackPosition(packPosition(p)))).toEqual(positions);
    expect(line.length).toBeLessThanOrEqual(LINE_LENGTH);
  });
});

// All 150 games take a few seconds, more on a busy computer.
describe('loading the demo', { timeout: 30_000 }, () => {
  it('has something for the Deja vu session, from early moves too (D-576)', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(text)));
    await loadDemo();
    const { counts } = await sessionChoices();
    expect(counts.dejavu).toBeGreaterThanOrEqual(10);
  });

  it('brings analyzed games with mistakes, and an account that is not your own', async () => {
    const seen: number[] = [];
    await loadDemo((done) => seen.push(done));
    expect(seen).toEqual([10]);
    expect(await db.games.count()).toBe(FEW);
    expect(await db.analyses.count()).toBe(FEW);
    expect(await db.gameKeys.filter((k) => !!k.tactics).count()).toBe(FEW);
    expect(await db.mistakes.count()).toBeGreaterThan(FEW);
    expect(await ownAccounts()).toEqual([]);
    // The newest game is from yesterday, and none is from the future.
    const newest = await db.games.orderBy('playedAt').last();
    expect(newest!.playedAt).toBeLessThan(Date.now());
    // Loading it twice changes nothing.
    await loadDemo();
    expect(await db.games.count()).toBe(FEW);
  });

  it('never reaches the server (D-571)', async () => {
    await loadDemo();
    const puzzleId = (await db.mistakes.toCollection().primaryKeys())[0]!;
    await db.attempts.add({ puzzleId, solved: true, secondsTaken: 5, attemptedAt: 1 });
    await queueSync('attempt', { puzzleId, solved: true, secondsTaken: 5, attemptedAt: 1 });
    await setSignedIn(true);
    await syncNow().catch(() => undefined);
    // Also not when a new account gets everything in this browser.
    await queueEverything();
    await syncNow().catch(() => undefined);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter((c) => c.body.includes('demo-'))).toEqual([]);
    expect(await db.syncQueue.count()).toBe(0);
    expect(await db.attempts.count()).toBe(1);
  });

  it('can be removed without asking the server', async () => {
    await loadDemo();
    await setSignedIn(true);
    await removeAccount(DEMO_ACCOUNT);
    expect(calls.filter((c) => c.url.includes('/accounts/'))).toEqual([]);
    expect(await db.games.where('id').startsWith(DEMO_ID).count()).toBe(0);
    expect(await db.mistakes.count()).toBe(0);
    expect(await db.accounts.count()).toBe(0);
  });
});
