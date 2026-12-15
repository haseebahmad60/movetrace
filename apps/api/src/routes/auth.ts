import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  createSession,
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
import { parseBody } from '../validate';

const credentials = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email({ message: 'Enter a valid email address' })),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .max(200, 'Password is too long'),
});

/** Signup and login are limited per IP address, to slow down password guessing. */
const authRateLimit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

export function authRoutes(app: FastifyInstance, db: Db, config: Config) {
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

  app.post('/api/auth/signup', authRateLimit, async (req, reply) => {
    const body = parseBody(credentials, req.body, reply);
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
    const [user] = await db.select().from(users).where(eq(users.email, body.email));
    const ok = await verifyPassword(
      user?.passwordHash ?? (await dummyPasswordHash()),
      body.password,
    );
    // Same message for "no such user" and "wrong password", so emails can't be probed.
    if (!user || !ok) return reply.code(401).send({ error: 'Wrong email or password' });
    await startSession(reply, user.id);
    return { user: { id: user.id, email: user.email } };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await deleteSession(db, token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  app.get('/api/auth/me', { preHandler: requireUser }, async (req) => ({ user: req.user }));
}
