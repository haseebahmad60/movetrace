import type { FastifyRateLimitStore, RateLimitPluginOptions } from '@fastify/rate-limit';
import { eq, sql } from 'drizzle-orm';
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

/** Hashed with a secret, so the table holds no IP addresses or emails. */
const hashKey = (secret: string, text: string) =>
  createHmac('sha256', secret).update(text).digest('base64url');

/** This many wrong passwords for one account, then a pause (D-451). */
export const MAX_FAILED_LOGINS = 10;
const GUESS_WINDOW_MS = 15 * 60_000;

/**
 * Counts password guesses per account, from wherever they come. The limit per IP address
 * doesn't stop someone who guesses from a thousand computers. The guess is counted before the
 * password is checked, so guesses sent at the same moment can't slip through.
 */
export function passwordGuesses(db: Db, secret = 'movetrace') {
  const id = (account: string) => hashKey(secret, `guess|${account}`);
  return {
    /** Counts one guess. Gives the seconds to wait when there were too many, else null. */
    async count(account: string): Promise<number | null> {
      const { current, ttl } = await countHit(db, id(account), GUESS_WINDOW_MS);
      return current > MAX_FAILED_LOGINS ? Math.max(1, Math.ceil(ttl / 1000)) : null;
    },
    /** The password was right: start again from zero. */
    async forget(account: string) {
      await db.delete(rateLimits).where(eq(rateLimits.key, id(account)));
    },
  };
}

/** Counts something for the whole site, whoever does it (D-541). Gives the number this hour. */
export async function countForAll(db: Db, what: string, secret = 'movetrace'): Promise<number> {
  return (await countHit(db, hashKey(secret, `all|${what}`), 60 * 60_000)).current;
}

/** The store class for @fastify/rate-limit, which makes the objects itself. */
export function rateLimitStore(
  db: Db,
  secret = 'movetrace',
): NonNullable<RateLimitPluginOptions['store']> {
  class DatabaseStore {
    constructor(private readonly route: string) {}

    incr(key: string, cb: Count, timeWindow: number) {
      const id = hashKey(secret, `${this.route}|${key}`);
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
