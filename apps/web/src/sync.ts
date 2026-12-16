import type { ReviewState } from '@movetrace/core';
import { api } from './api';
import { db, type PuzzleAttempt, type StoredMistake } from './db';

/**
 * Adds an item to the sync queue. Everything is saved locally first; syncNow() sends
 * the queue to the API when the user is logged in and online. This is what lets the
 * app work offline.
 */
export async function queueSync(
  kind: 'game' | 'attempt' | 'review' | 'settings',
  payload: unknown,
) {
  await db.syncQueue.add({ kind, payload, createdAt: Date.now() });
}

export interface SyncResult {
  games: number;
  progress: number;
  skipped: number;
}

/**
 * Sends everything in the queue. Games first, because the server needs a puzzle's game
 * before it can store reviews and attempts for it. Items are removed from the queue
 * only after the server accepted them, so a failed sync is simply retried later.
 */
export async function syncNow(): Promise<SyncResult> {
  const items = await db.syncQueue.toArray();
  const gameItems = items.filter((i) => i.kind === 'game');
  const progressItems = items.filter((i) => i.kind === 'review' || i.kind === 'attempt');
  const settingsItems = items.filter((i) => i.kind === 'settings');
  const result: SyncResult = { games: 0, progress: 0, skipped: 0 };

  // Group games by account, 100 per request.
  const gameIds = [...new Set(gameItems.map((i) => (i.payload as { gameId: string }).gameId))];
  const games = (await db.games.bulkGet(gameIds)).filter((g) => g !== undefined);
  const byAccount = new Map<string, typeof games>();
  for (const g of games) byAccount.set(g.account, [...(byAccount.get(g.account) ?? []), g]);

  for (const [username, list] of byAccount) {
    for (let i = 0; i < list.length; i += 100) {
      const chunk = list.slice(i, i + 100);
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
          };
        }),
      );
      await api('POST', '/sync/games', {
        account: { platform: 'chesscom', username },
        games: payloadGames,
      });
      result.games += chunk.length;
    }
  }
  await db.syncQueue.bulkDelete(gameItems.map((i) => i.id!));

  for (let i = 0; i < progressItems.length; i += 500) {
    const chunk = progressItems.slice(i, i + 500);
    const res = await api<{ saved: number; skipped: number }>('POST', '/sync/progress', {
      reviews: chunk
        .filter((x) => x.kind === 'review')
        .map((x) => toServerReview(x.payload as ReviewState)),
      attempts: chunk.filter((x) => x.kind === 'attempt').map((x) => x.payload as PuzzleAttempt),
    });
    result.progress += res.saved;
    result.skipped += res.skipped;
    await db.syncQueue.bulkDelete(chunk.map((x) => x.id!));
  }

  // Settings: only the newest value matters.
  const latest = settingsItems.at(-1);
  if (latest) {
    await api('PUT', '/settings', latest.payload);
    await db.syncQueue.bulkDelete(settingsItems.map((x) => x.id!));
  }
  return result;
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
 * them in the browser), so the accounts are restored and "Import new games" fetches them.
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
  const tables = [db.accounts, db.mistakes, db.reviews, db.attempts, db.settings];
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
    // The server's goal only fills in when this browser never set one.
    if (!(await db.settings.get('dailyGoal')))
      await db.settings.put({ key: 'dailyGoal', value: state.settings.dailyGoal });
  });
  return { mistakes, reviews, attempts };
}
