import { useSyncExternalStore } from 'react';
import type { ReviewState } from '@movetrace/core';
import { api, ApiError } from './api';
import { stampAttempts } from './attempt-stamps';
import { db, type PuzzleAttempt, type StoredMistake, type SyncItem } from './db';

/*
 * The sync queue (learn note 11, decision D-038).
 *
 * Everything is saved in IndexedDB first. queueSync() adds a row to `syncQueue`, and
 * syncNow() sends the queue to the API when the user is signed in. A row is deleted only
 * after the server said it stored it. Rows the server skipped (their game isn't on the
 * server yet) stay, the game is queued, and they go through on the next pass.
 *
 * Sync starts by itself a few seconds after a change, when the browser comes back online,
 * and when the tab is hidden. Only one sync runs at a time, also across tabs.
 */

export type SyncKind = 'game' | 'attempt' | 'review' | 'settings';

/** Wait this long after the last change before syncing, so a run of puzzles is one request. */
export const AUTO_SYNC_DELAY_MS = 8_000;
const PROGRESS_BATCH = 500;
const GAME_BATCH = 100;

export async function queueSync(kind: SyncKind, payload: unknown) {
  await db.syncQueue.add({ kind, payload, createdAt: Date.now() });
  scheduleSync();
}

export interface SyncResult {
  games: number;
  progress: number;
  /** Items the server could not take yet. They stay queued. */
  skipped: number;
}

// ---------------------------------------------------------------------------
// Status, shown in the header and on Settings.

export interface SyncStatus {
  /** True once the user signed in on this browser. Without it nothing is sent. */
  signedIn: boolean;
  syncing: boolean;
  lastSyncedAt: number | null;
  error: string | null;
  /** Items the last sync had to leave in the queue. */
  waiting: number;
}

let status: SyncStatus = {
  signedIn: false,
  syncing: false,
  lastSyncedAt: null,
  error: null,
  waiting: 0,
};
const listeners = new Set<() => void>();

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l());
}

export function getSyncStatus(): SyncStatus {
  return status;
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => status,
  );
}

/** Called after login (true) and logout (false). Remembered in this browser. */
export async function setSignedIn(signedIn: boolean) {
  await db.settings.put({ key: 'syncSignedIn', value: signedIn });
  setStatus({ signedIn, error: null });
  if (signedIn) scheduleSync(1_000);
}

// ---------------------------------------------------------------------------
// One sync at a time.

let inflight: Promise<SyncResult> | null = null;
let followUp: Promise<SyncResult> | null = null;

/**
 * Sends everything in the queue. If a sync is already running, this waits for it and
 * then runs once more, so items queued in the meantime are not left behind. Calls made
 * while waiting share that one extra run.
 */
export function syncNow(): Promise<SyncResult> {
  if (!inflight) return start();
  followUp ??= inflight
    .catch(() => undefined)
    .then(() => {
      followUp = null;
      return start();
    });
  return followUp;
}

function start(): Promise<SyncResult> {
  inflight = withLock(runSync).finally(() => {
    inflight = null;
  });
  return inflight;
}

/** The Web Locks API makes two open tabs take turns instead of sending the same rows. */
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? locks.request('movetrace-sync', fn) : fn();
}

async function runSync(): Promise<SyncResult> {
  setStatus({ syncing: true });
  try {
    const result: SyncResult = { games: 0, progress: 0, skipped: 0 };
    // Two passes: if the first skipped puzzles whose game wasn't sent, those games are
    // queued, and the second pass sends them and retries the puzzles.
    for (let pass = 0; pass < 2; pass++) {
      result.games += await sendGames();
      const p = await sendProgress();
      result.progress += p.saved;
      result.skipped = p.skipped;
      if (!p.queuedGames) break;
    }
    await sendSettings();
    const now = Date.now();
    await db.settings.put({ key: 'lastSyncedAt', value: now });
    setStatus({ syncing: false, lastSyncedAt: now, error: null, waiting: result.skipped });
    return result;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      await db.settings.put({ key: 'syncSignedIn', value: false });
      setStatus({ syncing: false, signedIn: false, error: 'Signed out. Log in again to sync.' });
    } else {
      setStatus({ syncing: false, error: describeError(err) });
    }
    throw err;
  }
}

function describeError(err: unknown): string {
  if (err instanceof ApiError) return `Sync failed: ${err.message}`;
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    return 'You are offline. Changes are saved here and will sync when you are back online.';
  return "Sync failed: couldn't reach the server. It will try again.";
}

// ---------------------------------------------------------------------------
// The three kinds of upload.

/** Games first, because the server needs a puzzle's game before it can store its progress. */
async function sendGames(): Promise<number> {
  const items = (await db.syncQueue.toArray()).filter((i) => i.kind === 'game');
  if (!items.length) return 0;
  const queueIds = new Map<string, number[]>();
  // Games whose mistakes here are their whole set even without an analysis: a backup
  // replaced their moves and the old mistakes were removed (D-071).
  const complete = new Set<string>();
  for (const i of items) {
    const { gameId, mistakesComplete } = i.payload as {
      gameId: string;
      mistakesComplete?: boolean;
    };
    queueIds.set(gameId, [...(queueIds.get(gameId) ?? []), i.id!]);
    if (mistakesComplete) complete.add(gameId);
  }
  const gameIds = [...queueIds.keys()];
  const found = await db.games.bulkGet(gameIds);
  // A game removed from this browser has nothing left to send.
  const gone = gameIds.filter((_, k) => !found[k]);
  if (gone.length) await db.syncQueue.bulkDelete(gone.flatMap((id) => queueIds.get(id)!));

  const games = found.filter((g) => g !== undefined);
  const byAccount = new Map<string, typeof games>();
  for (const g of games) byAccount.set(g.account, [...(byAccount.get(g.account) ?? []), g]);

  let sent = 0;
  for (const [username, list] of byAccount) {
    for (let i = 0; i < list.length; i += GAME_BATCH) {
      const chunk = list.slice(i, i + GAME_BATCH);
      const payloadGames = await Promise.all(
        chunk.map(async (g) => {
          const [mistakes, analysis] = await Promise.all([
            db.mistakes.where('gameId').equals(g.id).toArray(),
            db.analyses.get(g.id),
          ]);
          return {
            platformGameId: g.platformGameId,
            url: g.url,
            playedAt: g.playedAt,
            timeControl: g.timeControl,
            timeClass: g.timeClass,
            color: g.color,
            result: g.result,
            opponent: g.opponent,
            openingEco: g.openingEco,
            analyzedAt: analysis?.analyzedAt ?? null,
            mistakes: mistakes.map(toServerMistake),
            // With an analysis here, these are all of the game's current mistakes, so the
            // server archives the ones a newer analysis no longer finds (D-060).
            mistakesComplete: analysis !== undefined || complete.has(g.id),
          };
        }),
      );
      await api('POST', '/sync/games', {
        account: { platform: 'chesscom', username },
        games: payloadGames,
      });
      // Delete only the rows read above: a game analyzed again meanwhile queues a new row.
      await db.syncQueue.bulkDelete(chunk.flatMap((g) => queueIds.get(g.id)!));
      sent += chunk.length;
    }
  }
  return sent;
}

interface Outgoing {
  /** The queue row sent to the server, as its client id. */
  clientId: number;
  /** Every queue row this one stands for (older reviews of the same puzzle, repeats). */
  rows: number[];
  puzzleId: string;
  body: Record<string, unknown>;
}

/**
 * Reviews and attempts. Only the newest review of each puzzle is sent; once the server
 * has it, the older rows go too. The same attempt queued twice is sent once.
 */
export function planProgress(items: SyncItem[]): { reviews: Outgoing[]; attempts: Outgoing[] } {
  const reviews = new Map<string, Outgoing>();
  const attempts = new Map<string, Outgoing>();
  for (const item of [...items].sort((a, b) => a.id! - b.id!)) {
    if (item.kind === 'review') {
      const r = item.payload as ReviewState;
      const prev = reviews.get(r.puzzleId);
      reviews.set(r.puzzleId, {
        clientId: item.id!,
        rows: [...(prev?.rows ?? []), item.id!],
        puzzleId: r.puzzleId,
        body: { ...toServerReview(r), clientId: item.id!, updatedAt: item.createdAt },
      });
    } else if (item.kind === 'attempt') {
      const a = item.payload as PuzzleAttempt;
      const key = `${a.puzzleId}@${a.attemptedAt}`;
      const prev = attempts.get(key);
      if (prev) {
        prev.rows.push(item.id!);
        continue;
      }
      attempts.set(key, {
        clientId: item.id!,
        rows: [item.id!],
        puzzleId: a.puzzleId,
        body: {
          clientId: item.id!,
          puzzleId: a.puzzleId,
          solved: a.solved,
          secondsTaken: a.secondsTaken,
          attemptedAt: a.attemptedAt,
          ...(a.moves !== undefined && { moves: a.moves }),
          ...(a.kind !== undefined && { kind: a.kind }),
          ...(a.length !== undefined && { length: a.length }),
          ...(a.usedHelp !== undefined && { usedHelp: a.usedHelp }),
          ...(a.puzzleRating !== undefined && { puzzleRating: a.puzzleRating }),
        },
      });
    }
  }
  return { reviews: [...reviews.values()], attempts: [...attempts.values()] };
}

interface ProgressResponse {
  saved: number;
  skipped: number;
  savedIds?: number[];
  skippedIds?: number[];
  /** Puzzles the server archived after a newer analysis (D-060). Never retried. */
  rejectedIds?: number[];
}

async function sendProgress(): Promise<{ saved: number; skipped: number; queuedGames: boolean }> {
  const items = (await db.syncQueue.toArray()).filter(
    (i) => i.kind === 'review' || i.kind === 'attempt',
  );
  const plan = planProgress(items);
  const all = [...plan.reviews, ...plan.attempts];
  let saved = 0;
  const skippedPuzzles = new Set<string>();

  for (let i = 0; i < all.length; i += PROGRESS_BATCH) {
    const chunk = all.slice(i, i + PROGRESS_BATCH);
    const reviewSet = new Set(plan.reviews);
    const res = await api<ProgressResponse>('POST', '/sync/progress', {
      reviews: chunk.filter((x) => reviewSet.has(x)).map((x) => x.body),
      attempts: chunk.filter((x) => !reviewSet.has(x)).map((x) => x.body),
    });

    let done: Outgoing[];
    if (res.savedIds) {
      const ok = new Set(res.savedIds);
      const refused = new Set(res.rejectedIds ?? []);
      // Rejected rows leave the queue too: the puzzle is gone on the server, and a
      // retry would be refused forever. The attempt itself stays in this browser.
      done = chunk.filter((x) => ok.has(x.clientId) || refused.has(x.clientId));
      for (const x of chunk)
        if (!ok.has(x.clientId) && !refused.has(x.clientId)) skippedPuzzles.add(x.puzzleId);
    } else {
      // An older server only sends counts. Drop rows only when nothing was skipped;
      // otherwise keep the whole chunk. Repeats are harmless (see the server route).
      done = res.skipped === 0 ? chunk : [];
      if (res.skipped) for (const x of chunk) skippedPuzzles.add(x.puzzleId);
    }
    await db.syncQueue.bulkDelete(done.flatMap((x) => x.rows));
    saved += done.length;
  }

  const queuedGames = await queueMissingGames(skippedPuzzles);
  const skipped = all.filter((x) => skippedPuzzles.has(x.puzzleId)).length;
  return { saved, skipped, queuedGames };
}

/**
 * For puzzles the server skipped, queue their game (if this browser has it and it isn't
 * queued already). Returns true if anything was queued, so the caller runs another pass.
 */
async function queueMissingGames(puzzleIds: Set<string>): Promise<boolean> {
  if (!puzzleIds.size) return false;
  const gameIds = [...new Set([...puzzleIds].map((id) => id.slice(0, id.lastIndexOf(':'))))];
  const queued = new Set(
    (await db.syncQueue.toArray())
      .filter((i) => i.kind === 'game')
      .map((i) => (i.payload as { gameId: string }).gameId),
  );
  const local = await db.games.bulkGet(gameIds);
  const toQueue = gameIds.filter((id, k) => local[k] && !queued.has(id));
  if (!toQueue.length) return false;
  await db.syncQueue.bulkAdd(
    toQueue.map((gameId) => ({ kind: 'game', payload: { gameId }, createdAt: Date.now() })),
  );
  return true;
}

/** Settings: only the newest value matters. */
async function sendSettings() {
  const items = (await db.syncQueue.toArray()).filter((i) => i.kind === 'settings');
  const latest = items.at(-1);
  if (!latest) return;
  await api('PUT', '/settings', latest.payload);
  await db.syncQueue.bulkDelete(items.map((x) => x.id!));
}

function toServerMistake(m: StoredMistake) {
  return {
    ply: m.ply,
    fenBefore: m.fenBefore,
    playedUci: m.playedUci,
    playedSan: m.playedSan,
    bestUci: m.bestUci,
    winBefore: m.winBefore,
    winAfter: m.winAfter,
    kind: m.kind,
    phase: m.phase,
    clockSeconds: m.clockSeconds,
    positionKey: m.positionKey,
    structureKey: m.structureKey,
    motifs: m.motifs,
  };
}

function toServerReview(r: ReviewState) {
  return {
    puzzleId: r.puzzleId,
    dueAt: r.dueAt,
    intervalDays: r.intervalDays,
    ease: r.ease,
    successStreak: r.successStreak,
    retired: r.retired,
  };
}

// ---------------------------------------------------------------------------
// Automatic sync.

let timer: ReturnType<typeof setTimeout> | null = null;
let failures = 0;

/** Syncs after `delayMs`, restarting the wait if called again (a debounce). */
export function scheduleSync(delayMs = AUTO_SYNC_DELAY_MS) {
  if (!status.signedIn) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void autoSync();
  }, delayMs);
}

/** Syncs now if a sync was waiting to start. Used when the tab is hidden or closed. */
export function flushSync() {
  if (!timer) return;
  clearTimeout(timer);
  timer = null;
  void autoSync();
}

async function autoSync() {
  if (!status.signedIn) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    // The "online" event starts it again.
    setStatus({ error: describeError(null) });
    return;
  }
  if ((await db.syncQueue.count()) <= status.waiting && !status.error) return;
  try {
    await syncNow();
    failures = 0;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return;
    // Back off: 30 s, 1 min, 2 min ... up to 10 min.
    failures++;
    scheduleSync(Math.min(30_000 * 2 ** (failures - 1), 600_000));
  }
}

let started = false;

/** Reads the saved sync state and starts listening. Called once when the app starts. */
export async function initAutoSync() {
  if (started) return;
  started = true;
  const [signedIn, last] = await Promise.all([
    db.settings.get('syncSignedIn'),
    db.settings.get('lastSyncedAt'),
  ]);
  setStatus({
    signedIn: signedIn?.value === true,
    lastSyncedAt: typeof last?.value === 'number' ? last.value : null,
  });
  window.addEventListener('online', () => {
    failures = 0;
    setStatus({ error: null });
    scheduleSync(1_000);
  });
  window.addEventListener('offline', () => setStatus({ error: describeError(null) }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSync();
  });
  if (status.signedIn) scheduleSync(2_000);
}

/** For tests: forget the in-memory state between cases. */
export function resetSyncForTests() {
  if (timer) clearTimeout(timer);
  timer = null;
  failures = 0;
  inflight = null;
  followUp = null;
  status = { signedIn: false, syncing: false, lastSyncedAt: null, error: null, waiting: 0 };
}

// ---------------------------------------------------------------------------
// Restore from the server.

interface ServerState {
  accounts: { platform: 'chesscom'; username: string }[];
  mistakes: (Omit<StoredMistake, 'id' | 'drop'> & { platformGameId: string })[];
  reviews: ReviewState[];
  attempts: Omit<PuzzleAttempt, 'id'>[];
  settings: { dailyGoal: number };
}

/**
 * Pulls the user's saved progress from the server into this browser. Used after
 * logging in on a new device, or after clearing the browser. Local data wins where both
 * exist; the server only fills gaps. Game PGNs are not on the server (the plan keeps
 * them in the browser), so the accounts are restored and "Import newest games" fetches them.
 */
export async function pullState(): Promise<{
  mistakes: number;
  reviews: number;
  attempts: number;
}> {
  const state = await api<ServerState>('GET', '/sync/state');
  let mistakes = 0;
  let reviews = 0;
  let attempts = 0;
  const tables = [db.accounts, db.mistakes, db.reviews, db.attempts, db.settings, db.syncQueue];
  await db.transaction('rw', tables, async () => {
    for (const a of state.accounts) {
      const id = `chesscom:${a.username}`;
      if (!(await db.accounts.get(id))) {
        await db.accounts.put({
          id,
          platform: 'chesscom',
          username: a.username,
          lastImportedAt: null,
        });
      }
    }
    for (const { platformGameId: _p, ...m } of state.mistakes) {
      const id = `${m.gameId}:${m.ply}`;
      if (await db.mistakes.get(id)) continue;
      await db.mistakes.put({ ...m, id, drop: Math.round((m.winBefore - m.winAfter) * 10) / 10 });
      mistakes++;
    }
    for (const r of state.reviews) {
      if (await db.reviews.get(r.puzzleId)) continue;
      await db.reviews.put(r);
      reviews++;
    }
    // An attempt is the same one if it's for the same puzzle at the same moment.
    for (const a of state.attempts) {
      const here = await db.attempts.where('puzzleId').equals(a.puzzleId).toArray();
      if (here.some((x) => x.attemptedAt === a.attemptedAt)) continue;
      await db.attempts.add(a);
      attempts++;
    }
    // Attempts from older clients have no stamps: take them from the puzzles here (D-074).
    await stampAttempts(state.attempts.filter((a) => a.kind === undefined).map((a) => a.puzzleId));
    // The server's goal only fills in when this browser never set one.
    if (!(await db.settings.get('dailyGoal')))
      await db.settings.put({ key: 'dailyGoal', value: state.settings.dailyGoal });
  });
  return { mistakes, reviews, attempts };
}
