import { and, eq, ne } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  extendSession,
  requireUser,
  SESSION_COOKIE,
  sessionIdFromToken,
  setSessionCookie,
} from '../auth';
import type { Config } from '../config';
import type { Db } from '../db/client';
import { reminders } from '../db/schema';
import { reportError } from '../errors';
import { isPublicKey, isPushAddress, pushFrom, type Push } from '../push';
import { WELCOME } from '../reminders';
import { parseBody } from '../validate';

function isTimeZone(text: string): boolean {
  try {
    return !!new Intl.DateTimeFormat('en', { timeZone: text });
  } catch {
    return false;
  }
}

const reminderBody = z.object({
  endpoint: z.string().max(2000).refine(isPushAddress, 'Unknown message service'),
  p256dh: z.string().max(100).refine(isPublicKey, 'Not a public key'),
  auth: z.string().regex(/^[\w-]{22}={0,2}$/),
  hour: z.number().int().min(0).max(23),
  timeZone: z.string().max(60).refine(isTimeZone, 'Unknown time zone'),
  account: z.string().trim().toLowerCase().min(1).max(50).nullable(),
  /** The player has just turned it on. A first message shows right away that it works. */
  first: z.boolean().optional(),
});

/** An address and two keys need no more. And each call can make us send a message. */
const small = {
  onRequest: requireUser,
  bodyLimit: 4 * 1024,
  config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
};

/** The daily reminder of the browser that asks (D-615). The sending is in reminders.ts. */
export function reminderRoutes(app: FastifyInstance, db: Db, config: Config) {
  let push: Push | undefined;
  // Made at the first use: it takes a moment, and most requests never need it.
  const sender = () => (push ??= pushFrom(config.ALLOWED_ORIGINS[0]!, config.PROXY_SECRET));
  /** requireUser has checked the cookie before these run. */
  const tokenOf = (req: FastifyRequest) => req.cookies[SESSION_COOKIE]!;
  const loginOf = (req: FastifyRequest) => sessionIdFromToken(tokenOf(req));

  /** Whose messages the browser should take: only those signed with this key. */
  app.get('/api/reminder', { onRequest: requireUser }, async () => ({ key: sender().publicKey }));

  /** Turns it on, or changes it. The app also calls this at each start, to keep it right. */
  app.put('/api/reminder', small, async (req, reply) => {
    const body = parseBody(reminderBody, req.body, reply);
    if (!body) return;
    const { first, ...values } = body;
    if (first) {
      const taken = await sender()
        .send(values, WELCOME)
        .catch(async (err: unknown) => {
          await reportError(err, 'Turning on a reminder');
          return false;
        });
      if (!taken)
        return reply.code(409).send({
          error: "Your browser's message service did not take a first message. Try again later.",
        });
    }
    const sessionId = loginOf(req);
    // An earlier login in the same browser may still have it.
    await db
      .delete(reminders)
      .where(and(eq(reminders.endpoint, values.endpoint), ne(reminders.sessionId, sessionId)));
    await db
      .insert(reminders)
      .values({ sessionId, ...values })
      .onConflictDoUpdate({ target: reminders.sessionId, set: values });
    // A login ends after 30 days, and the reminder with it, without a word. So this one lasts
    // for as long as the player keeps opening the app.
    const ends = await extendSession(db, tokenOf(req), config.SESSION_DAYS);
    setSessionCookie(reply, tokenOf(req), ends, config.COOKIE_SECURE);
    return reply.code(204).send();
  });

  app.delete('/api/reminder', { onRequest: requireUser }, async (req, reply) => {
    await db.delete(reminders).where(eq(reminders.sessionId, loginOf(req)));
    return reply.code(204).send();
  });
}
