import { db } from './db';

/**
 * Adds an item to the sync queue. Everything is saved locally first; the sync client
 * sends the queue to the API when the user is logged in and online.
 */
export async function queueSync(kind: string, payload: unknown) {
  await db.syncQueue.add({ kind, payload, createdAt: Date.now() });
}
