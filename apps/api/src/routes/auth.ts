import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  countOtherSessions,
  createSession,
  deleteOtherSessions,
  deleteSession,
  dummyPasswordHash,
  hashPassword,
  requireUser,
  SESSION_COOKIE,
  verifyPassword,
} from '../auth';
import type { Config } from '../config';
import type { Db } from '../db/client';
import { users } from '../db/schema';
import { isCommonPassword } from '../passwords';
import { passwordGuesses } from '../rate-limit';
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

/** Signup and login are limited per IP address, to slow down password guessing. */
const authRateLimit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };
/** Nobody needs many accounts, but a school or a phone network can share one address (D-451). */
const signupRateLimit = { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } };

export function authRoutes(app: FastifyInstance, db: Db, config: Config) {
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
    if (!user || !ok) return reply.code(401).send({ error: 'Wrong email or password' });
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

  app.get('/api/auth/me', { preHandler: requireUser }, async (req) => {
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
  app.post('/api/auth/logout-others', { preHandler: requireUser }, async (req, reply) => {
    await deleteOtherSessions(db, req.user!.id, req.cookies[SESSION_COOKIE] ?? '');
    return reply.code(204).send();
  });

  /**
   * Change the password, or set one on a Google-only account. The current password is
   * required when there is one, so someone at an unlocked computer can't take the account.
   */
  const passwordChange = z.object({
    current: z.string().max(200).optional(),
    next: newPassword,
  });
  app.post(
    '/api/auth/password',
    { ...authRateLimit, preHandler: requireUser },
    async (req, reply) => {
      const body = parseBody(passwordChange, req.body, reply);
      if (!body) return;
      const [row] = await db.select().from(users).where(eq(users.id, req.user!.id));
      if (row?.passwordHash) {
        if (!(await mayGuess(reply, row.id))) return;
        if (!(await verifyPassword(row.passwordHash, body.current ?? '')))
          return reply.code(401).send({ error: 'Your current password is wrong' });
        await guesses.forget(row.id);
      }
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
  app.delete('/api/account', { preHandler: requireUser }, async (req, reply) => {
    await db.delete(users).where(eq(users.id, req.user!.id));
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  googleRoutes(app, db, config, startSession);
}
