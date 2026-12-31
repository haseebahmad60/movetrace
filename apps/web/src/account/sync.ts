import { useSyncExternalStore } from 'react';
import { fairMotifs, plainId, type ReviewState, type TrainingResults } from '@movetrace/core';
import {
  countedGames,
  queueOldAnalyses,
  skipOldAnalyses,
  takeAnalyses,
  toServerAnalysis,
} from './analyses';
import { api, ApiError } from './api';
import { stampAttempts } from './attempt-stamps';
import { sendAllRepeats, skipOldRepeats, syncRepeats } from './repeats';
import { haveResults, sendAllResults, sendResults, skipOldResults, takeResults } from './results';
import {
  db,
  type PuzzleAttempt,
  type GameAnalysis,
  type ServerAnalysis,
  type StoredMistake,
  type StoredReview,
  type SyncItem,
} from '../data/db';
import { reportError } from '../errors';
import { DEMO_ID } from '../games/demo-file';
import { setPref } from '../settings/prefs';
import { gameOfPuzzle, localGameIds, plyOfPuzzle, type LocalGameId } from './view-ids';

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

export type SyncKind = 'game' | 'attempt' | 'review' | 'settings' | 'result';

/** Wait this long after the last change before syncing, so a run of puzzles is one request. */
export const AUTO_SYNC_DELAY_MS = 8_000;
const PROGRESS_BATCH = 500;
const GAME_BATCH = 100;
/** Rows per page when reading from the server, of each kind. The server allows up to 1000. */
const PULL_PAGE = 1000;
/** Fewer rows than this arrive at once, so a progress bar would only flicker. */
const SHOW_PROGRESS_FROM = 500;
/** Coming back to the tab after this long looks for what other devices did. */
const PULL_AGAIN_MS = 5 * 60_000;

export async function queueSync(kind: SyncKind, payload: unknown) {
  await db.syncQueue.add({ kind, payload, createdAt: Date.now() });
  scheduleSync();
}

/** A drill, a game won back, a Lichess puzzle or a rating that changed here (D-629). */
export const queueResults = (results: TrainingResults) => queueSync('result', results);

export interface SyncResult {
  games: number;
  progress: number;
  /** Items the server could not take yet. They stay queued. */
  skipped: number;
  /** What came from the server: progress from other devices, or a whole restore. */
  restored: { mistakes: number; reviews: number; attempts: number; results: boolean };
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
  /** While a large account is being read from the server: rows done, and rows in all. */
  restoring: { done: number; total: number } | null;
}

let status: SyncStatus = {
  signedIn: false,
  syncing: false,
  lastSyncedAt: null,
  error: null,
  waiting: 0,
  restoring: null,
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

/**
 * True while a large account is being restored. The numbers in the header read whole
 * tables, and would do so again after every page: with 84,000 rows that took most of the
 * time. They wait until it is done.
 */
export function useRestoring(): boolean {
  return useSyncStatus().restoring !== null;
}

/** Called after login (true) and logout (false). Remembered in this browser. */
export async function setSignedIn(signedIn: boolean) {
  await db.settings.put({ key: 'syncSignedIn', value: signedIn });
  brokeOffAt = null; // it may be another account
  setStatus({ signedIn, error: null });
  if (signedIn) {
    pullDue = true;
    scheduleSync(1_000);
  }
}

/**
 * True until this page has read the server's changes to the end. It starts true, so opening
 * the app fetches what other devices did, and goes on with a restore that broke off.
 */
let pullDue = true;

/** How far a restore was when the connection broke. The next sync counts on from there. */
let brokeOffAt: SyncStatus['restoring'] = null;

// ---------------------------------------------------------------------------
// Which account has the data of this browser (D-344, learn note 75).

/** Who logged in here last. */
export interface Login {
  id: string;
  email: string;
}

/** Stays after a logout: what this browser sent is still in that account. */
export async function lastLogin(): Promise<Login | null> {
  return ((await db.settings.get('syncUser'))?.value as Login | undefined) ?? null;
}

/**
 * Notes who is logged in. A row leaves the queue once one account has it, so an empty queue
 * says nothing about another account. When somebody else logs in here, the page asks whether
 * the games and puzzles of this browser belong in the new account too, and until the answer
 * (queueEverything or keepOut) nothing from before is sent.
 */
export async function loggedInAs({ id, email }: Login): Promise<void> {
  const tables = [
    db.settings,
    db.syncQueue,
    db.games,
    db.mistakes,
    db.serverAnalyses,
    db.positionEvals,
  ];
  await db.transaction('rw', tables, async () => {
    const before = await lastLogin();
    await db.settings.put({ key: 'syncUser', value: { id, email } satisfies Login });
    if (!before || before.id === id) return;
    // The reminder was the choice of somebody else (D-615).
    setPref('reminder', 'off');
    await db.serverAnalyses.clear();
    if (!(await db.games.count()) && !(await db.mistakes.count()) && !(await haveResults())) return;
    await db.syncQueue.clear();
    await db.settings.put({ key: 'syncOther', value: before.email });
    await skipOld(id);
  });
  await setSignedIn(true);
}

/** Notes that this account has what is here, although it was never sent. */
async function skipOld(userId: string): Promise<void> {
  await skipOldAnalyses(userId);
  await skipOldResults(userId);
  await skipOldRepeats(userId);
}

/** The email of an earlier login whose data is here and not in this account, or null. */
export async function dataOfOtherLogin(): Promise<string | null> {
  return ((await db.settings.get('syncOther'))?.value as string | undefined) ?? null;
}

/** The answer "leave it out": the data stays in this browser only. */
export async function keepOut(): Promise<void> {
  await db.settings.delete('syncOther');
}

/**
 * Queues everything in this browser, for an account that has none of it. Sending something
 * twice is harmless: the server keeps one of each. A try at a puzzle that is no longer here
 * is left out, because the server has nothing to store it with.
 */
export async function queueEverything(): Promise<void> {
  const tables = [db.games, db.mistakes, db.attempts, db.reviews, db.settings, db.syncQueue];
  await db.transaction('rw', tables, async () => {
    const createdAt = Date.now();
    const queue = (kind: SyncKind, payloads: unknown[]) =>
      db.syncQueue.bulkAdd(payloads.map((payload) => ({ kind, payload, createdAt })));
    const [games, puzzles, attempts, reviews, goal] = await Promise.all([
      db.games.toCollection().primaryKeys(),
      db.mistakes.toCollection().primaryKeys(),
      db.attempts.toArray(),
      db.reviews.toArray(),
      db.settings.get('dailyGoal'),
    ]);
    const here = new Set<string>(puzzles);
    await db.syncQueue.clear();
    await queue(
      'game',
      games.map((gameId) => ({ gameId })),
    );
    await queue(
      'attempt',
      attempts.filter((a) => here.has(a.puzzleId)).map(({ id: _id, ...a }) => a),
    );
    await queue(
      'review',
      reviews.filter((r) => here.has(r.puzzleId)).map(({ revision: _revision, ...r }) => r),
    );
    if (goal) await queue('settings', [{ dailyGoal: goal.value }]);
    await sendAllResults();
    await db.settings.delete('syncOther');
  });
  await sendAllRepeats();
  scheduleSync(1_000);
}

/** The account was deleted: nothing here is on the server, and the next account gets it all. */
export async function accountDeleted(): Promise<void> {
  await setSignedIn(false);
  await queueEverything();
  await db.settings.bulkDelete(['syncUser', 'syncCursor', 'lastSyncedAt']);
  setStatus({ lastSyncedAt: null, waiting: 0 });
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
  inflight = withSyncLock(runSync).finally(() => {
    inflight = null;
  });
  return inflight;
}

/** The Web Locks API makes two open tabs take turns instead of sending the same rows. */
export function withSyncLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? locks.request('movetrace-sync', fn) : fn();
}

async function runSync(): Promise<SyncResult> {
  setStatus({ syncing: true });
  try {
    const result: SyncResult = {
      games: 0,
      progress: 0,
      skipped: 0,
      restored: { mistakes: 0, reviews: 0, attempts: 0, results: false },
    };
    const user = await lastLogin();
    // The question whose data this is can be older than this version, which sends more (D-344).
    if (user && (await dataOfOtherLogin())) await skipOld(user.id);
    const counted = user ? await countedGames(user.id) : [];
    await dropDemo();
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
    // Sending comes first: work that exists only in this browser is what could get lost.
    const pulled = await pullChanges();
    result.restored = pulled.restored;
    // Restored attempts without their puzzle's stamps got them here (D-074): send them back.
    if (pulled.stamped) await sendProgress();
    if (user && pulled.upToDate && (await queueOldAnalyses(user.id, counted))) await sendGames();
    if (user && pulled.resultsKnown) result.progress += await sendResults(user.id);
    await takeAnalyses();
    if (user && pulled.repeats !== undefined)
      await syncRepeats(user.id, pulled.repeats).catch((err: unknown) => {
        if (!(err instanceof ApiError) || err.status === 401) throw err;
        // The server refuses them. They only save work, and everything else is synced.
        reportError(err, 'Answers for repeated positions');
      });
    const now = Date.now();
    await db.settings.put({ key: 'lastSyncedAt', value: now });
    failures = 0;
    setStatus({ syncing: false, lastSyncedAt: now, error: null, waiting: result.skipped });
    return result;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      await db.settings.put({ key: 'syncSignedIn', value: false });
      setStatus({
        syncing: false,
        restoring: null,
        signedIn: false,
        error: 'Signed out. Log in again to sync.',
      });
    } else {
      brokeOffAt = status.restoring ?? brokeOffAt;
      setStatus({
        syncing: false,
        restoring: null,
        error: brokeOffAt
          ? `Your progress is ${percent(brokeOffAt)}% restored. The connection broke; it goes on from there by itself.`
          : describeError(err),
      });
      retryLater();
    }
    throw err;
  }
}

/** The demo games are nobody's own, so they and the tries at their puzzles stay here (D-571). */
async function dropDemo(): Promise<void> {
  await db.syncQueue
    .filter((i) => {
      const { gameId, puzzleId } = i.payload as { gameId?: string; puzzleId?: string };
      return (gameId ?? puzzleId ?? '').startsWith(DEMO_ID);
    })
    .delete();
}

export function percent({ done, total }: { done: number; total: number }): number {
  return Math.min(100, Math.floor((100 * done) / Math.max(1, total)));
}

function describeError(err: unknown): string {
  if (err instanceof ApiError) return `Sync failed: ${err.message}`;
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    return 'You are offline. Changes are saved here and will sync when you are back online.';
  return "Sync failed: couldn't reach the server. It will try again.";
}

// ---------------------------------------------------------------------------
// The uploads. Results have their own file (results.ts).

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
            analysis: toServerAnalysis(analysis),
          };
        }),
      );
      const res = await api<GamesResponse>('POST', '/sync/games', {
        account: { platform: 'chesscom', username },
        games: payloadGames,
      });
      await takeNewer(chunk, res.newer ?? []);
      // Delete only the rows read above: a game analyzed again meanwhile queues a new row.
      await db.syncQueue.bulkDelete(chunk.flatMap((g) => queueIds.get(g.id)!));
      sent += chunk.length;
    }
  }
  return sent;
}

type ServerMistake = Omit<StoredMistake, 'id' | 'drop'> & { platformGameId: string };

interface GamesResponse {
  /**
   * Games where the server has a newer analysis than the one sent (D-273). It kept its own,
   * and gives all of its mistakes, so this browser can catch up.
   */
  newer?: { platformGameId: string; analyzedAt: number; mistakes: ServerMistake[] }[];
}

/** Replaces the mistakes of games that were analyzed again on another device, all at once. */
async function takeNewer(
  sent: readonly { id: string; platformGameId: string }[],
  newer: NonNullable<GamesResponse['newer']>,
) {
  if (!newer.length) return;
  const idOf = new Map(sent.map((g) => [g.platformGameId, g.id]));
  const tables = [db.analyses, db.mistakes, db.attempts, db.syncQueue];
  await db.transaction('rw', tables, async () => {
    for (const { platformGameId, analyzedAt, mistakes } of newer) {
      const gameId = idOf.get(platformGameId);
      const analysis = gameId ? await db.analyses.get(gameId) : undefined;
      // Analyzed again here since it was sent: that one is newer still, and is in the queue.
      if (!gameId || !isOlder(analysis, analyzedAt)) continue;
      const old = await db.mistakes.where('gameId').equals(gameId).toArray();
      const before = new Map(old.map((m) => [m.id, m]));
      const next = mistakes.map((m) => fromServer(m, gameId, before.get(`${gameId}:${m.ply}`)));
      await stampAttempts(before.keys());
      await db.mistakes.bulkDelete([...before.keys()]);
      await db.mistakes.bulkPut(next);
      if (analysis) await db.analyses.put({ ...analysis, supersededAt: analyzedAt });
    }
  });
}

const isOlder = (analysis: GameAnalysis | undefined, serverAnalyzedAt: number) =>
  !analysis || Math.max(analysis.analyzedAt, analysis.supersededAt ?? 0) < serverAnalyzedAt;

/**
 * A mistake from the server as it is stored here. When the server has no engine lines (sent
 * before D-278), those of `before` stay if it is still the same mistake and best move.
 */
function fromServer(m: ServerMistake, gameId: string, before?: StoredMistake): StoredMistake {
  const { platformGameId: _p, ...rest } = m;
  const same =
    before?.fenBefore === m.fenBefore &&
    before.playedUci === m.playedUci &&
    before.bestUci === m.bestUci;
  return {
    ...rest,
    gameId,
    id: `${gameId}:${m.ply}`,
    drop: Math.round((m.winBefore - m.winAfter) * 10) / 10,
    // Another device may still run an older version (D-500).
    motifs: fairMotifs(m),
    // Null when the other device ran an older version: the clock here is right.
    clockBefore: m.clockBefore ?? (same ? before.clockBefore : null) ?? null,
    ...(same && !m.goodMoves && before.goodMoves && { goodMoves: before.goodMoves }),
    ...(same && !m.drawnBy && before.drawnBy && { drawnBy: before.drawnBy }),
    ...(same && !m.bestLine && before.bestLine && { bestLine: before.bestLine }),
    ...(same &&
      !m.refutationLine &&
      before.refutationLine && { refutationLine: before.refutationLine }),
  };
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
          puzzleId: plainId(a.puzzleId),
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
  /**
   * The new revision of each stored review. `state` is there when the server kept another
   * state than the one sent, because another device had changed the puzzle too (D-261).
   */
  reviews?: { puzzleId: string; revision: number; state?: ReviewState }[];
}

/** A random name for this browser, so the server can tell its own reviews from others'. */
async function deviceId(): Promise<string> {
  return db.transaction('rw', db.settings, async () => {
    const saved = await db.settings.get('syncDevice');
    if (typeof saved?.value === 'string') return saved.value;
    const id = crypto.randomUUID();
    await db.settings.put({ key: 'syncDevice', value: id });
    return id;
  });
}

/** Puzzles with a review waiting in the queue: this browser's state is news to the server. */
async function unsentReviews(): Promise<Set<string>> {
  const rows = await db.syncQueue.filter((i) => i.kind === 'review').toArray();
  return new Set(rows.map((i) => (i.payload as ReviewState).puzzleId));
}

/** Notes what the server made of the reviews just sent. Inside the caller's transaction. */
async function applySettled(settled: NonNullable<ProgressResponse['reviews']>) {
  if (!settled.length) return;
  const unsent = await unsentReviews();
  const here = await db.reviews.bulkGet(settled.map((r) => r.puzzleId));
  const next: StoredReview[] = [];
  settled.forEach(({ puzzleId, revision, state }, k) => {
    if (!state) {
      if (here[k]) next.push({ ...here[k], revision });
    } else if (!unsent.has(puzzleId)) next.push({ ...state, revision });
    // Practiced again meanwhile: the old revision stays, so the server merges once more.
  });
  await db.reviews.bulkPut(next);
}

async function sendProgress(): Promise<{ saved: number; skipped: number; queuedGames: boolean }> {
  const items = (await db.syncQueue.toArray()).filter(
    (i) => i.kind === 'review' || i.kind === 'attempt',
  );
  const plan = planProgress(items);
  const device = await deviceId();
  const all = [...plan.reviews, ...plan.attempts];
  let saved = 0;
  const skippedPuzzles = new Set<string>();

  for (let i = 0; i < all.length; i += PROGRESS_BATCH) {
    const chunk = all.slice(i, i + PROGRESS_BATCH);
    const reviewSet = new Set(plan.reviews);
    const reviews = chunk.filter((x) => reviewSet.has(x));
    // The version each state was built on, read now: an earlier sync may have raised it.
    const stored = await db.reviews.bulkGet(reviews.map((x) => x.puzzleId));
    const res = await api<ProgressResponse>('POST', '/sync/progress', {
      device,
      reviews: reviews.map((x, k) => {
        const revision = stored[k]?.revision;
        return { ...x.body, ...(revision !== undefined && { baseRevision: revision }) };
      }),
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
    const localOf = new Map(reviews.map((x) => [plainId(x.puzzleId), x.puzzleId]));
    const settled = (res.reviews ?? []).map((r) => {
      const puzzleId = localOf.get(r.puzzleId) ?? r.puzzleId;
      return { ...r, puzzleId, ...(r.state && { state: { ...r.state, puzzleId } }) };
    });
    await db.transaction('rw', db.syncQueue, db.reviews, async () => {
      await db.syncQueue.bulkDelete(done.flatMap((x) => x.rows));
      await applySettled(settled);
    });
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
  const gameIds = [...new Set([...puzzleIds].map(gameOfPuzzle))];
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
    ...(m.clockBefore !== undefined && { clockBefore: m.clockBefore }),
    positionKey: m.positionKey,
    structureKey: m.structureKey,
    motifs: m.motifs,
    ...(m.bestLine && { bestLine: m.bestLine }),
    ...(m.refutationLine && { refutationLine: m.refutationLine }),
    ...(m.drawnBy && { drawnBy: m.drawnBy }),
    ...(m.goodMoves && { goodMoves: m.goodMoves }),
  };
}

function toServerReview(r: ReviewState) {
  return {
    puzzleId: plainId(r.puzzleId),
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

/** Something new that isn't in the queue: the check of repeated positions found answers (D-631). */
export function syncSoon() {
  pullDue = true;
  scheduleSync();
}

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
  const nothingToSend = (await db.syncQueue.count()) <= status.waiting;
  if (nothingToSend && !pullDue && !status.error) return;
  // A sync that fails says so in the status and plans its own retry.
  await syncNow().catch(() => undefined);
}

/** After a failed sync: again in 30 s, 1 min, 2 min ... up to 10 min, or with the one that waits. */
function retryLater() {
  failures++;
  if (!timer) scheduleSync(Math.min(30_000 * 2 ** (failures - 1), 600_000));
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
    else if (Date.now() - (status.lastSyncedAt ?? 0) > PULL_AGAIN_MS) {
      pullDue = true;
      scheduleSync(1_000);
    }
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
  pullDue = true;
  brokeOffAt = null;
  status = {
    signedIn: false,
    syncing: false,
    lastSyncedAt: null,
    error: null,
    waiting: 0,
    restoring: null,
  };
}

// ---------------------------------------------------------------------------
// Reading from the server.

interface ServerChanges {
  accounts: { platform: 'chesscom'; username: string }[];
  mistakes: (ServerMistake & {
    /** When the game was analyzed that this comes from. */
    analyzedAt?: number | null;
    /** A newer analysis no longer finds this mistake (D-060, D-273). */
    archived?: boolean;
  })[];
  reviews: (ReviewState & { revision: number })[];
  attempts: Omit<PuzzleAttempt, 'id'>[];
  settings: { dailyGoal: number };
  /** Games with engine results there (D-612). Missing from an older server. */
  analyses?: ServerAnalysis[];
  /** The server keeps the numbers of good moves (D-614). Missing from an older one. */
  goodMoves?: boolean;
  /** Drills, games won back, Lichess puzzles, ratings (D-629). Missing from an older server. */
  results?: TrainingResults;
  /** The last upload of answers for repeated positions (D-631). Missing from an older server. */
  repeats?: number;
  /** Where to go on next time. Only the server can read it. */
  cursor: string;
  /** False when this was the last page. */
  more: boolean;
  /** Rows left from the cursor that was sent. Only when asked for. */
  total?: number;
}

/**
 * Reads what changed on the server, a page at a time (D-260, learn note 58). On a new
 * browser that is everything: a restore. Later it is what other devices did.
 *
 * Each page is written in one transaction together with the cursor. If the connection
 * breaks or the tab closes, the pages so far stay, and the next sync goes on after them.
 *
 * Games are not on the server (the plan keeps PGNs in the browser), so the accounts are
 * restored and "Import newest games" fetches them.
 */
async function pullChanges() {
  const result = await readChanges();
  // Browsers that read their puzzles before D-361 don't know which account those are from.
  // They read everything once more, after the changes above: a mistake that was dropped is
  // only sent to a browser that goes on from its cursor.
  if (await accountsUnknown()) {
    await db.settings.delete('syncCursor');
    const { accountsSent } = await readChanges();
    // An older server doesn't say it: ask again next time.
    if (accountsSent) await db.settings.put({ key: 'accountsKnown', value: true });
  }
  return result;
}

async function accountsUnknown(): Promise<boolean> {
  if ((await db.settings.get('accountsKnown'))?.value === true) return false;
  if ((await db.accounts.count()) < 2) return false;
  const here = new Set<string>(await db.games.toCollection().primaryKeys());
  return (await db.mistakes.filter((m) => !m.account && !here.has(m.gameId)).count()) > 0;
}

async function readChanges() {
  const restored = { mistakes: 0, reviews: 0, attempts: 0, results: false };
  const have = new Set<string>();
  let stamped = false;
  let accountsSent = true;
  let upToDate = true;
  let resultsKnown = true;
  let repeats: number | undefined;
  let done = brokeOffAt?.done ?? 0;
  let total = 0;
  for (let first = true, more = true; more; first = false) {
    const saved = (await db.settings.get('syncCursor'))?.value;
    const query = new URLSearchParams({
      limit: String(PULL_PAGE),
      archived: '1',
      analyses: '1',
      results: '1',
    });
    if (typeof saved === 'string') query.set('cursor', saved);
    if (first) query.set('count', '1');
    const page = await api<ServerChanges>('GET', `/sync/changes?${query}`);
    const added = await applyChanges(page, have);
    restored.mistakes += added.mistakes;
    restored.reviews += added.reviews;
    restored.attempts += added.attempts;
    restored.results ||= added.results;
    stamped ||= added.stamped;
    accountsSent &&= page.mistakes.every((m) => m.account !== undefined);
    upToDate &&= page.goodMoves === true;
    resultsKnown &&= page.results !== undefined;
    repeats = page.repeats;
    // The server counts the rows that are left.
    if (page.total !== undefined) total = done + page.total;
    done +=
      page.mistakes.length +
      page.reviews.length +
      page.attempts.length +
      (page.analyses?.length ?? 0);
    more = page.more;
    if (total >= SHOW_PROGRESS_FROM) setStatus({ restoring: { done, total } });
  }
  pullDue = false;
  brokeOffAt = null;
  setStatus({ restoring: null });
  return { restored, stamped, accountsSent, upToDate, resultsKnown, repeats };
}

/** An attempt is the same one if it's for the same puzzle at the same moment. */
const attemptKey = (a: { puzzleId: string; attemptedAt: number }) =>
  `${a.puzzleId}@${a.attemptedAt}`;

/**
 * Writes one page. An attempt that is already here stays as it is. A mistake that is here
 * changes only when it comes from a newer analysis than this browser's (D-273). A review is
 * replaced by the server's, unless this browser has a newer one still to send: the server
 * settles that when it arrives. `have` holds the keys of the attempts here, between pages.
 */
async function applyChanges(page: ServerChanges, have: Set<string>) {
  const tables = [
    db.accounts,
    db.games,
    db.analyses,
    db.mistakes,
    db.reviews,
    db.attempts,
    db.settings,
    db.syncQueue,
    db.serverAnalyses,
  ];
  return db.transaction('rw', tables, async () => {
    if (page.analyses) await db.serverAnalyses.bulkPut(page.analyses);
    for (const a of page.accounts) {
      const id = `chesscom:${a.username}`;
      if (!(await db.accounts.get(id)))
        await db.accounts.put({
          id,
          platform: 'chesscom',
          username: a.username,
          lastImportedAt: null,
        });
    }

    // The server's names for games, as this browser has them (D-272).
    const localGame = await localGameIds([
      ...page.mistakes.map((m) => m.gameId),
      ...[...page.reviews, ...page.attempts].map((x) => gameOfPuzzle(x.puzzleId)),
    ]);
    const localPuzzle = <T extends { puzzleId: string }>(x: T): T => {
      const ply = plyOfPuzzle(x.puzzleId);
      return { ...x, puzzleId: `${localGame(gameOfPuzzle(x.puzzleId), ply)}:${ply}` };
    };
    const newMistakes = await applyMistakes(page.mistakes, localGame);

    const unsent = page.reviews.length ? await unsentReviews() : new Set<string>();
    const reviews = page.reviews.map(localPuzzle).filter((r) => !unsent.has(r.puzzleId));
    const haveReviews = await db.reviews.bulkGet(reviews.map((r) => r.puzzleId));
    const here = new Set(haveReviews.flatMap((r) => r?.puzzleId ?? []));
    // What this browser sent itself comes back once, with the revision it already has.
    const newReviews = reviews.filter((r, k) => haveReviews[k]?.revision !== r.revision);
    await db.reviews.bulkPut(newReviews);

    // Looking up the attempts of 1,000 puzzles took most of a large restore, so the keys of
    // all attempts are read once and kept for the next page. Another count than expected
    // means something else wrote an attempt meanwhile: read them again.
    if (page.attempts.length && have.size !== (await db.attempts.count())) {
      have.clear();
      for (const a of await db.attempts.toArray()) have.add(attemptKey(a));
    }
    const newAttempts = page.attempts.map(localPuzzle).filter((a) => {
      const key = attemptKey(a);
      if (have.has(key)) return false;
      have.add(key);
      return true;
    });
    await db.attempts.bulkAdd(newAttempts);
    // Attempts from older clients have no stamps: take them from the puzzles here (D-074).
    // The server sends all mistakes before the first attempt, so the puzzles are here.
    const stamped = await stampAttempts(
      page.attempts.filter((a) => a.kind === undefined).map((a) => localPuzzle(a).puzzleId),
    );

    await takeGoal(page.settings.dailyGoal);
    const results = page.results ? await takeResults(page.results) : false;
    await db.settings.put({ key: 'syncCursor', value: page.cursor });
    return {
      mistakes: newMistakes,
      reviews: newReviews.filter((r) => !here.has(r.puzzleId)).length,
      attempts: newAttempts.length,
      results,
      stamped: stamped.size > 0,
    };
  });
}

/**
 * The goal of the account is the goal here (D-629). Not while one that was set here waits to be
 * sent, and not before the player said whose goal this is (D-344).
 */
async function takeGoal(value: number) {
  const waits = await db.syncQueue.filter((i) => i.kind === 'settings').count();
  if (waits || (await dataOfOtherLogin())) return;
  if ((await db.settings.get('dailyGoal'))?.value === value) return;
  await db.settings.put({ key: 'dailyGoal', value });
}

/**
 * Writes the mistakes of one page and returns how many are new here. One made by an older
 * analysis than this browser's is skipped. From a newer one it replaces the mistake here, or
 * takes it away if that analysis no longer finds it.
 */
async function applyMistakes(
  rows: ServerChanges['mistakes'],
  localGame: LocalGameId,
): Promise<number> {
  if (!rows.length) return 0;
  const gameIds = rows.map((m) => localGame(m.gameId, m.ply));
  const ids = rows.map((m, k) => `${gameIds[k]!}:${m.ply}`);
  const here = await db.mistakes.bulkGet(ids);
  const unique = [...new Set(gameIds)];
  const analyses = new Map(
    (await db.analyses.bulkGet(unique)).flatMap((a) => (a ? [[a.gameId, a] as const] : [])),
  );
  const put: StoredMistake[] = [];
  const gone: string[] = [];
  const superseded = new Map<string, GameAnalysis>();
  let added = 0;
  rows.forEach(({ analyzedAt, archived, ...m }, k) => {
    const gameId = gameIds[k]!;
    const analysis = analyses.get(gameId);
    const newer = analyzedAt != null && isOlder(analysis, analyzedAt);
    // Every row of one newer analysis counts, also the ones on the next page.
    const sameNewer = analyzedAt != null && analysis?.supersededAt === analyzedAt;
    const take = newer || sameNewer;
    if (archived) {
      if (here[k] && take) gone.push(ids[k]!);
    } else if (!here[k] ? !analysis || take : take) {
      put.push(fromServer(m, gameId, here[k]));
      if (!here[k]) added++;
    } else {
      // Not newer, but this one may lack its account (D-361) or its number of good moves (D-614).
      const mine = here[k];
      if (!mine) return;
      const account = !mine.account && !analysis ? m.account : undefined;
      const goodMoves = !mine.goodMoves && mine.bestUci === m.bestUci ? m.goodMoves : undefined;
      if (account || goodMoves)
        put.push({ ...mine, ...(account && { account }), ...(goodMoves && { goodMoves }) });
      return;
    }
    if (analysis && newer) superseded.set(gameId, { ...analysis, supersededAt: analyzedAt });
  });
  await stampAttempts([...put.map((m) => m.id), ...gone]);
  await db.mistakes.bulkDelete(gone);
  await db.mistakes.bulkPut(put);
  await db.analyses.bulkPut([...superseded.values()]);
  return added;
}
