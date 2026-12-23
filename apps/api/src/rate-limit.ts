import type { FastifyRateLimitStore, RateLimitPluginOptions } from '@fastify/rate-limit';
import { sql } from 'drizzle-orm';
import { createHmac } from 'node:crypto';
import type { Db } from './db/client';
import { rateLimits } from './db/schema';

/*
 * Where rate limits are counted (D-263).
 *
 * On Vercel several copies of the API can run at once, each with its own memory. Counted in
 * memory, "10 logins a minute" becomes 10 per copy. So the routes with their own, strict
 * limit (sign-up, log-in, password, Google) count in the database, which all copies share.
 * The general limit of 300 a minute stays in memory: it only stops floods, and a database
 * write for every request would cost more than it protects.
 */

type Count = Parameters<FastifyRateLimitStore['incr']>[1];

/** One counter per key and window, in the memory of this copy. */
class MemoryStore {
  private readonly hits = new Map<string, { current: number; resetsAt: number }>();

  incr(key: string, cb: Count, timeWindow: number) {
    const now = Date.now();
    let hit = this.hits.get(key);
    if (!hit || hit.resetsAt <= now) {
      // A crowd of addresses must not fill the memory.
      if (this.hits.size >= 5000) this.hits.clear();
      hit = { current: 0, resetsAt: now + timeWindow };
      this.hits.set(key, hit);
    }
    hit.current++;
    cb(null, { current: hit.current, ttl: hit.resetsAt - now });
  }
}

/**
 * Adds one to a counter and returns it. A single statement, so two copies counting at the
 * same moment can't both read the old number. The time is the database's, not ours.
 */
export async function countHit(db: Db, key: string, windowMs: number) {
  const end = sql`now() + ${windowMs}::int * interval '1 millisecond'`;
  const over = sql`${rateLimits.resetsAt} <= now()`;
  const [row] = await db
    .insert(rateLimits)
    .values({ key, hits: 1, resetsAt: end as unknown as Date })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        hits: sql`CASE WHEN ${over} THEN 1 ELSE ${rateLimits.hits} + 1 END`,
        resetsAt: sql`CASE WHEN ${over} THEN ${end} ELSE ${rateLimits.resetsAt} END`,
      },
    })
    .returning({
      current: rateLimits.hits,
      ttl: sql<number>`ceil(extract(epoch FROM ${rateLimits.resetsAt} - now()) * 1000)::int`,
    });
  // A new window: a good moment to throw away the finished ones.
  if (row!.current === 1) await db.delete(rateLimits).where(over);
  return row!;
}

/** The store class for @fastify/rate-limit, which makes the objects itself. */
export function rateLimitStore(
  db: Db,
  secret = 'movetrace',
): NonNullable<RateLimitPluginOptions['store']> {
  class DatabaseStore {
    constructor(private readonly route: string) {}

    incr(key: string, cb: Count, timeWindow: number) {
      // Hashed with a secret, so the table holds no IP addresses.
      const id = createHmac('sha256', secret).update(`${this.route}|${key}`).digest('base64url');
      countHit(db, id, timeWindow).then(
        (r) => cb(null, r),
        (err: Error) => cb(err),
      );
    }

    child() {
      return this;
    }
  }

  return class extends MemoryStore {
    /** Called for each route that sets its own limit. */
    child(options: { routeInfo?: { url?: string } }) {
      return new DatabaseStore(options.routeInfo?.url ?? '');
    }
  } as unknown as NonNullable<RateLimitPluginOptions['store']>;
}
