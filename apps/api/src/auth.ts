import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { and, eq, gt, lt, ne } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from './db/client';
import { sessions, users } from './db/schema';

export const SESSION_COOKIE = 'mt_session';

/** argon2id with the library's defaults (memory-hard, about 50 ms per hash). */
export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  return verify(passwordHash, password);
}

/**
 * A hash of a password nobody has. When someone logs in with an unknown email we still
 * run verify() against this, so the response takes as long as for a real account.
 * Otherwise an attacker could find out which emails exist by timing the answers.
 */
let dummyHash: Promise<string> | null = null;
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hash(randomBytes(16).toString('hex'));
  return dummyHash;
}

/** What createSession makes. Anything else in the cookie is not worth a query. */
const TOKEN = /^[\w-]{43}$/;

/** Session ids in the database are SHA-256 hashes of the cookie token. */
export function sessionIdFromToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(db: Db, userId: string, days: number) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + days * 86_400_000);
  // Sessions are only added here, so clearing the expired ones here keeps the table small,
  // with no daily job. A daily job never ran on Vercel, which has no running server (D-262).
  await deleteExpiredSessions(db);
  await db.insert(sessions).values({ id: sessionIdFromToken(token), userId, expiresAt });
  return { token, expiresAt };
}

/** The login lasts `days` from now on. Returns when it ends. */
export async function extendSession(db: Db, token: string, days: number): Promise<Date> {
  const expiresAt = new Date(Date.now() + days * 86_400_000);
  await db
    .update(sessions)
    .set({ expiresAt })
    .where(eq(sessions.id, sessionIdFromToken(token)));
  return expiresAt;
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  expires: Date,
  secure: boolean,
) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true, // JavaScript on the page can't read it
    secure, // HTTPS only in production
    sameSite: 'lax', // not sent on cross-site POSTs (CSRF defense)
    path: '/',
    expires,
  });
}

export async function deleteSession(db: Db, token: string) {
  await db.delete(sessions).where(eq(sessions.id, sessionIdFromToken(token)));
}

/** Signs the user out everywhere but in the browser that holds `keepToken`. */
export async function deleteOtherSessions(db: Db, userId: string, keepToken: string) {
  await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), ne(sessions.id, sessionIdFromToken(keepToken))));
}

/** Signs the user out everywhere. */
export async function deleteAllSessions(db: Pick<Db, 'delete'>, userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

/** In how many other browsers and devices the user is logged in. */
export function countOtherSessions(db: Db, userId: string, thisToken: string): Promise<number> {
  return db.$count(
    sessions,
    and(
      eq(sessions.userId, userId),
      ne(sessions.id, sessionIdFromToken(thisToken)),
      gt(sessions.expiresAt, new Date()),
    ),
  );
}

export async function userForToken(db: Db, token: string) {
  if (!TOKEN.test(token)) return null;
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, sessionIdFromToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  return rows[0] ?? null;
}

/** Did this login start in the last few minutes? */
export async function isNewLogin(db: Db, token: string, minutes: number): Promise<boolean> {
  const since = new Date(Date.now() - minutes * 60_000);
  return (
    (await db.$count(
      sessions,
      and(eq(sessions.id, sessionIdFromToken(token)), gt(sessions.createdAt, since)),
    )) > 0
  );
}

/** Removes expired sessions. Called at every login. */
export async function deleteExpiredSessions(db: Db) {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
}

export interface SessionUser {
  id: string;
  email: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
  }
}

/** onRequest hook for routes that need a logged-in user. Sends 401 otherwise. */
export async function requireUser(req: FastifyRequest, reply: FastifyReply) {
  if (!req.user) return reply.code(401).send({ error: 'Not logged in' });
}
