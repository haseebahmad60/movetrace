import { packPosition, unpackPosition, type PackedPosition } from '@movetrace/core';
import { db } from '../data/db';
import { dataChanged } from '../data/generation';
import { DEFAULT_DEPTH } from '../engine/settings';
import { api } from './api';

/*
 * The engine's answers for the positions you repeat (D-520), on every device (D-631, learn note
 * 129). They are the same wherever they are worked out, and with thousands of games that keeps
 * a phone busy for many minutes. So a sync takes what the other devices found, and sends what
 * this one found. A row that the account has is marked as `shared`.
 */

const KEY = 'repeatsShared';
interface Shared {
  userId: string;
  /** The last upload of the account that this browser has. */
  after: number;
  /** How many answers there were here after the last sync. With as many now, none is new. */
  count: number;
}

/** Positions in one upload. The server takes no more. */
const BATCH = 1_000;

/** What this browser noted for this player, not for another one. */
async function noted(userId: string): Promise<Shared | undefined> {
  const shared = (await db.settings.get(KEY))?.value as Shared | undefined;
  return shared?.userId === userId ? shared : undefined;
}

/** Nothing from before belongs in this account by itself: the player is asked (D-344). */
export async function skipOldRepeats(userId: string): Promise<void> {
  if (await noted(userId)) return;
  await db.positionEvals.toCollection().modify({ shared: true });
  await db.settings.put({ key: KEY, value: { userId, after: 0, count: 0 } satisfies Shared });
}

/** `latest` is the account's last upload, as the server says with every sync. */
export async function syncRepeats(userId: string, latest: number): Promise<void> {
  const saved = await noted(userId);
  const before = await db.positionEvals.count();
  let after = saved?.after ?? 0;
  while (after < latest) {
    const page = await api<{ positions: [string, PackedPosition][]; after: number }>(
      'GET',
      `/sync/repeats?depth=${DEFAULT_DEPTH}&after=${after}`,
    );
    await db.positionEvals.bulkPut(
      page.positions.map(([key, p]) => ({ key, ...unpackPosition(p), shared: true })),
    );
    // Nothing more at this depth.
    after = page.positions.length ? page.after : latest;
  }
  const count = await db.positionEvals.count();
  if (count !== before) dataChanged();

  if (count !== saved?.count) {
    const found = await db.positionEvals.filter((p) => !p.shared).toArray();
    for (let i = 0; i < found.length; i += BATCH) {
      const part = found.slice(i, i + BATCH);
      const positions = part.map((p) => [p.key, packPosition(p)]);
      await api('POST', '/sync/repeats', { depth: DEFAULT_DEPTH, positions });
      await db.positionEvals.bulkPut(part.map((p) => ({ ...p, shared: true })));
    }
  }
  await db.settings.put({ key: KEY, value: { userId, after, count } satisfies Shared });
}

/** The next sync sends every answer there is, whoever is logged in. */
export async function sendAllRepeats(): Promise<void> {
  await db.positionEvals.toCollection().modify({ shared: false });
  await db.settings.delete(KEY);
}
