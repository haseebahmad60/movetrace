import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  countOtherSessions,
  createSession,
  deleteOtherSessions,
  deleteSession,
  dummyPasswordHash,
  hashPassword,
  isNewLogin,
  requireUser,
  SESSION_COOKIE,
  verifyPassword,
} from '../auth';
import type { Config } from '../config';
import type { Db } from '../db/client';
import { users } from '../db/schema';
import { reportError } from '../errors';
import { isLeakedPassword } from '../leaked';
import type { Limits } from '../limits';
import { isCommonPassword } from '../passwords';
import { countForAll, passwordGuesses } from '../rate-limit';
import { parseBody } from '../validate';
import { googleRoutes } from './google';

const newPassword = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(200, 'Password is too long')
  .refine((p) => !isCommonPassword(p), 'That password is too easy to guess. Choose another one.');

const credentials = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email({ message: 'Enter a valid email address' })),
  /** Not checked against the rules for new ones, so an older easy password still logs in. */
  password: z.string().min(1).max(200, 'Password is too long'),
});
const signupBody = credentials
  .extend({ password: newPassword })
  .refine((b) => b.password.toLowerCase() !== b.email, {
    path: ['password'],
    message: 'Your password must not be your email address',
  });

/** An email and two passwords need no more. Everyone may send these, also strangers (D-540). */
const smallBody = { bodyLimit: 4 * 1024 };
/** This many wrong passwords on the whole site in an hour is an attack: tell Haseeb (D-541). */
const MANY_WRONG_PASSWORDS = 200;
/** How new a Google login must be to count as proof (D-543). */
const NEW_LOGIN_MINUTES = 15;

/** Signup and login are limited per IP address, to slow down password guessing. */
const authRateLimit = { ...smallBody, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };
/** Nobody needs many accounts, but a school or a phone network can share one address (D-451). */
const signupRateLimit = { ...smallBody, config: { rateLimit: { max: 30, timeWindow: '1 hour' } } };

export function authRoutes(app: FastifyInstance, db: Db, config: Config, limits: Limits) {
  const guesses = passwordGuesses(db, config.PROXY_SECRET);

  /** Counts a password guess. After too many it answers 429 and returns false. */
  async function mayGuess(reply: FastifyReply, account: string) {
    const wait = await guesses.count(account);
    if (wait === null) return true;
    const minutes = Math.ceil(wait / 60);
    void reply
      .code(429)
      .header('retry-after', wait)
      .send({
        error: `Too many wrong passwords. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
      });
    return false;
  }

  /** Refuses a password from a public leak. Answers itself, and returns false then. */
  async function notLeaked(reply: FastifyReply, password: string) {
    if (!config.CHECK_LEAKED_PASSWORDS || !(await isLeakedPassword(password))) return true;
    void reply.code(400).send({
      error:
        'This password has leaked from another website, so attackers will try it. Choose another one.',
    });
    return false;
  }

  /** May a new account with a password be made now? Google checks its own users. Bots with many addresses only meet these two limits. */
  async function roomForAccount(): Promise<boolean> {
    const [size] = await db
      .select({
        full: sql<boolean>`pg_database_size(current_database()) > ${limits.databaseBytes}`,
      })
      .from(sql`(SELECT 1) AS one`);
    const full = size!.full;
    const many =
      !full && (await countForAll(db, 'signup', config.PROXY_SECRET)) > limits.signupsPerHour;
    // Once an hour, or the attack would fill the error reports too.
    if ((full || many) && (await countForAll(db, 'sign-ups paused', config.PROXY_SECRET)) === 1)
      await reportError(
        new Error(full ? 'The database is nearly full' : 'Very many sign-ups in one hour'),
        'Sign-ups are paused',
      );
    return !full && !many;
  }

  /**
   * Proof that the owner is here, and not someone with a stolen login or at an unlocked
   * computer (D-543): the password, or without one a login that has just happened. Answers
   * itself, and returns false when there is none.
   */
  async function isOwner(req: FastifyRequest, reply: FastifyReply, password: string | undefined) {
    const [row] = await db.select().from(users).where(eq(users.id, req.user!.id));
    if (row?.passwordHash) {
      if (!(await mayGuess(reply, row.id))) return false;
      if (await verifyPassword(row.passwordHash, password ?? '')) {
        await guesses.forget(row.id);
        return true;
      }
      void reply.code(401).send({ error: 'Your current password is wrong' });
      return false;
    }
    if (await isNewLogin(db, req.cookies[SESSION_COOKIE] ?? '', NEW_LOGIN_MINUTES)) return true;
    void reply.code(403).send({
      error: `To be sure it is you: log out, log in with Google again, and do this within ${NEW_LOGIN_MINUTES} minutes.`,
    });
    return false;
  }

  async function startSession(reply: FastifyReply, userId: string) {
    const { token, expiresAt } = await createSession(db, userId, config.SESSION_DAYS);
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true, // JavaScript on the page can't read it
      secure: config.COOKIE_SECURE, // HTTPS only in production
      sameSite: 'lax', // not sent on cross-site POSTs (CSRF defense)
      path: '/',
      expires: expiresAt,
    });
  }

  app.post('/api/auth/signup', signupRateLimit, async (req, reply) => {
    const body = parseBody(signupBody, req.body, reply);
    if (!body) return;
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, body.email));
    if (existing.length)
      return reply.code(409).send({ error: 'That email already has an account' });
    if (!(await notLeaked(reply, body.password))) return;
    if (!(await roomForAccount()))
      return reply.code(503).send({
        error: 'No new accounts right now. Try again later. Everything else works without one.',
      });

    const [user] = await db
      .insert(users)
      .values({ email: body.email, passwordHash: await hashPassword(body.password) })
      .returning({ id: users.id, email: users.email });
    await startSession(reply, user!.id);
    return reply.code(201).send({ user });
  });

  app.post('/api/auth/login', authRateLimit, async (req, reply) => {
    const body = parseBody(credentials, req.body, reply);
    if (!body) return;
    // Counted for unknown emails too: a limit only for real accounts would give them away.
    if (!(await mayGuess(reply, body.email))) return;
    const [user] = await db.select().from(users).where(eq(users.email, body.email));
    // Google-only accounts have no password: check against the dummy hash, which fails.
    const ok = await verifyPassword(
      user?.passwordHash ?? (await dummyPasswordHash()),
      body.password,
    );
    // Same message for "no such user" and "wrong password", so emails can't be probed.
    if (!user || !ok) {
      const wrong = await countForAll(db, 'wrong password', config.PROXY_SECRET);
      if (wrong === MANY_WRONG_PASSWORDS)
        await reportError(new Error('Very many wrong passwords in one hour'), 'Log-in');
      return reply.code(401).send({ error: 'Wrong email or password' });
    }
    await guesses.forget(body.email);
    await startSession(reply, user.id);
    return { user: { id: user.id, email: user.email } };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await deleteSession(db, token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  app.get('/api/auth/me', { onRequest: requireUser }, async (req) => {
    const [row] = await db
      .select({ passwordHash: users.passwordHash, googleSub: users.googleSub })
      .from(users)
      .where(eq(users.id, req.user!.id));
    return {
      user: {
        ...req.user,
        hasPassword: Boolean(row?.passwordHash),
        google: Boolean(row?.googleSub),
        otherSessions: await countOtherSessions(
          db,
          req.user!.id,
          req.cookies[SESSION_COOKIE] ?? '',
        ),
      },
    };
  });

  /** Logs the user out in every other browser: a lost phone, a computer at school (D-343). */
  app.post('/api/auth/logout-others', { onRequest: requireUser }, async (req, reply) => {
    await deleteOtherSessions(db, req.user!.id, req.cookies[SESSION_COOKIE] ?? '');
    return reply.code(204).send();
  });

  /**
   * Change the password, or set one on a Google-only account.
   */
  const passwordChange = z.object({
    current: z.string().max(200).optional(),
    next: newPassword,
  });
  app.post(
    '/api/auth/password',
    { ...authRateLimit, onRequest: requireUser },
    async (req, reply) => {
      const body = parseBody(passwordChange, req.body, reply);
      if (!body) return;
      if (!(await isOwner(req, reply, body.current))) return;
      if (!(await notLeaked(reply, body.next))) return;
      await db
        .update(users)
        .set({ passwordHash: await hashPassword(body.next) })
        .where(eq(users.id, req.user!.id));
      // Whoever knew the old password may be signed in somewhere: end those sessions (D-197).
      await deleteOtherSessions(db, req.user!.id, req.cookies[SESSION_COOKIE] ?? '');
      return reply.code(204).send();
    },
  );

  /**
   * Delete the account and everything saved with it (sessions, games, mistakes, reviews,
   * attempts all go through ON DELETE CASCADE). The browser's own copy is not touched.
   */
  const deletion = z.object({ password: z.string().max(200).optional() });
  app.delete('/api/account', { ...authRateLimit, onRequest: requireUser }, async (req, reply) => {
    const body = parseBody(deletion, req.body ?? {}, reply);
    if (!body || !(await isOwner(req, reply, body.password))) return;
    await db.delete(users).where(eq(users.id, req.user!.id));
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  googleRoutes(app, db, config, startSession);
}
