import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unpackPosition, type PackedPosition } from '@movetrace/core';
import {
  accountDeleted,
  getSyncStatus,
  keepOut,
  loggedInAs,
  queueEverything,
  resetSyncForTests,
  syncNow,
} from '../src/account/sync';
import { db, type StoredMistake } from '../src/data/db';
import { dataGeneration } from '../src/data/generation';
import { DEFAULT_DEPTH } from '../src/engine/settings';

/* The answers for repeated positions, on every device (D-631). */

type Row = [string, PackedPosition];
const ann = { id: 'u1', email: 'ann@example.com' };
const bob = { id: 'u2', email: 'bob@example.com' };

const row = (n: number, score = n): Row => [`position ${n}`, [score, 'e2e4 e7e5']];
const rows = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => row(from + i));
const local = ([key, p]: Row) => ({ key, ...unpackPosition(p) });
const find = (...found: Row[]) => db.positionEvals.bulkPut(found.map(local));
const here = async () => (await db.positionEvals.toCollection().primaryKeys()).length;

/** What the account has, one entry per upload. The first one is revision 1. */
let uploads: Row[][];
let reads: number;
/** An API from before D-631 says nothing about them. */
let old: boolean;
/** Uploads that still get through. */
let working: number;
/** The server says no to every upload. */
let refuses: boolean;

beforeEach(() => {
  resetSyncForTests();
  uploads = [];
  reads = 0;
  old = false;
  working = Infinity;
  refuses = false;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const json = (data: object) => new Response(JSON.stringify(data));
    const query = new URL(url, 'http://x').searchParams;
    if (url === '/api/sync/repeats') {
      if (working-- <= 0) throw new TypeError('Failed to fetch');
      if (refuses) return new Response('{"error":"Invalid input"}', { status: 400 });
      const body = JSON.parse(String(init.body)) as { depth: number; positions: Row[] };
      expect(body.depth).toBe(DEFAULT_DEPTH);
      uploads.push(body.positions);
      return new Response(null, { status: 204 });
    }
    if (url.startsWith('/api/sync/repeats')) {
      reads++;
      expect(query.get('depth')).toBe(String(DEFAULT_DEPTH));
      // One upload in each answer, so there is always more than one page.
      const after = Number(query.get('after'));
      const next = uploads[after];
      return json({ positions: next ?? [], after: next ? after + 1 : after });
    }
    if (!url.startsWith('/api/sync/changes')) return json({ savedIds: [], skippedIds: [] });
    return json({
      accounts: [],
      mistakes: [],
      reviews: [],
      attempts: [],
      settings: { dailyGoal: 5 },
      analyses: [],
      goodMoves: true,
      results: {},
      ...(!old && { repeats: uploads.length }),
      cursor: '',
      more: false,
    });
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('answers for repeated positions', () => {
  it('go to the account in parts, and later only the new ones', async () => {
    await find(...rows(0, 2500));
    await loggedInAs(ann);
    await syncNow();
    expect(uploads.map((u) => u.length)).toEqual([1000, 1000, 500]);
    expect(uploads.flat().sort()).toEqual(rows(0, 2500).sort());

    await find(row(3000));
    await syncNow();
    expect(uploads.slice(3)).toEqual([[row(3000)]]);
    await syncNow();
    reads = 0;
    await syncNow();
    expect(uploads).toHaveLength(4);
    expect(reads).toBe(0);
  });

  it('come from the other devices, and the pages hear of it', async () => {
    uploads = [[row(1), row(2)], [['position 3', ['#-2', '']]]];
    await find(row(2), row(4));
    await loggedInAs(ann);
    const generation = dataGeneration();
    await syncNow();
    expect(dataGeneration()).toBeGreaterThan(generation);
    expect(await here()).toBe(4);
    expect(await db.positionEvals.get('position 3')).toMatchObject({
      eval: { mate: -2 },
      bestUci: null,
      pv: [],
    });
    // Only what the account doesn't have yet.
    expect(uploads.slice(2)).toEqual([[row(4)]]);
  });

  it('go on where a broken connection stopped them', async () => {
    await find(...rows(0, 1500));
    await loggedInAs(ann);
    working = 1;
    await expect(syncNow()).rejects.toThrow();
    expect(getSyncStatus().error).not.toBeNull();
    working = Infinity;
    await syncNow();
    expect(uploads.map((u) => u.length)).toEqual([1000, 500]);
  });

  it('never stop the rest of the sync when the server refuses them', async () => {
    await find(row(1));
    await loggedInAs(ann);
    refuses = true;
    await syncNow();
    expect(getSyncStatus()).toMatchObject({ error: null, syncing: false });
    expect(getSyncStatus().lastSyncedAt).not.toBeNull();
    // They are not lost: the next sync tries again.
    refuses = false;
    await syncNow();
    expect(uploads).toEqual([[row(1)]]);
  });

  it('stay here with an older server', async () => {
    old = true;
    await find(row(1));
    await loggedInAs(ann);
    await syncNow();
    expect(uploads).toEqual([]);
    old = false;
    await syncNow();
    expect(uploads).toEqual([[row(1)]]);
  });
});

describe('another login in the same browser (D-344)', () => {
  beforeEach(async () => {
    await db.mistakes.put({ id: 'chesscom:1:3', gameId: 'chesscom:1' } as StoredMistake);
    await find(row(1));
    await loggedInAs(ann);
    await syncNow();
    // Found after the last sync of Ann.
    await find(row(2));
    uploads = [];
  });

  it('gets nothing from before by itself', async () => {
    await loggedInAs(bob);
    await syncNow();
    expect(uploads).toEqual([]);
    await find(row(3));
    await syncNow();
    expect(uploads).toEqual([[row(3)]]);
  });

  /** As an older version left it: before D-631 nothing was noted about the answers. */
  const fromBefore = async () => {
    await db.settings.delete('repeatsShared');
    await db.positionEvals.toCollection().modify({ shared: undefined });
  };

  it('gets nothing either that an older version saved', async () => {
    await fromBefore();
    await loggedInAs(bob);
    await keepOut();
    await syncNow();
    expect(uploads).toEqual([]);
  });

  it('gets nothing either when an older version asked whose this is', async () => {
    await loggedInAs(bob);
    await fromBefore();
    await syncNow();
    await keepOut();
    await syncNow();
    expect(uploads).toEqual([]);
  });

  it('gets everything when the player says so', async () => {
    await loggedInAs(bob);
    await syncNow();
    await queueEverything();
    await syncNow();
    expect(uploads).toEqual([[row(1), row(2)]]);
  });

  it('gets everything after the first account was deleted', async () => {
    await accountDeleted();
    await loggedInAs(bob);
    await syncNow();
    expect(uploads).toEqual([[row(1), row(2)]]);
  });
});
