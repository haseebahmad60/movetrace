import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyRequest } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { SESSION_COOKIE, userForToken } from './auth';
import type { Config } from './config';
import type { Db } from './db/client';
import { reportError, safeError } from './errors';
import { rateLimitStore } from './rate-limit';
import { authRoutes } from './routes/auth';
import { statsRoutes } from './routes/stats';
import { syncRoutes } from './routes/sync';

/**
 * The user's IP address, for rate limiting. In production every request arrives through
 * the Cloudflare Pages proxy, so req.ip is Cloudflare's address, the same for everyone.
 * The proxy sends the real address in x-client-ip, plus a shared secret. We only believe
 * x-client-ip when the secret matches; anyone calling the API directly could fake it.
 */
export function clientIp(req: FastifyRequest, proxySecret: string | undefined): string {
  const sent = req.headers['x-proxy-secret'];
  const ip = req.headers['x-client-ip'];
  if (!proxySecret || typeof sent !== 'string' || typeof ip !== 'string' || !ip) return req.ip;
  const a = Buffer.from(sent);
  const b = Buffer.from(proxySecret);
  // timingSafeEqual takes the same time however many characters match, so an attacker
  // can't guess the secret one character at a time by measuring response times.
  return a.length === b.length && timingSafeEqual(a, b) ? ip : req.ip;
}

/**
 * Why a state-changing request is refused, or null when it may go on (see the CSRF hook
 * in buildApp, decision D-063).
 */
export function originVerdict(
  origin: string | undefined,
  fetchSite: string | string[] | undefined,
  config: Pick<Config, 'ALLOWED_ORIGINS'>,
): string | null {
  if (fetchSite === 'cross-site') return 'Request from another site';
  if (origin !== undefined)
    return config.ALLOWED_ORIGINS.includes(origin) ? null : 'Request from an unknown origin';
  if (fetchSite === 'same-origin') return null;
  return 'Request without an Origin header';
}

export interface AppDeps {
  db: Db;
  config: Config;
  logger?: boolean;
}

/**
 * Builds the Fastify app without starting it.
 *
 * Keeping "build" and "listen" apart lets tests call routes with app.inject(),
 * which sends a fake request straight into Fastify. No port, no network.
 * The database is passed in, so tests can give it an in-memory PGlite database.
 */
export async function buildApp({ db, config, logger = false }: AppDeps) {
  const app = Fastify({
    // A failed query's message holds its values (an email, say): keep those out of the logs.
    logger: logger && { serializers: { err: safeError } },
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(cookie);
  // Global limit is generous; signup and login set their own stricter limit.
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    keyGenerator: (req) => clientIp(req, config.PROXY_SECRET),
    // The routes with their own limit count in the database (D-263).
    store: rateLimitStore(db, config.PROXY_SECRET),
  });

  app.decorateRequest('user', null);

  /**
   * CSRF defense, part 2 (part 1 is the SameSite=Lax cookie): a request that changes
   * data must come from one of our own pages (decision D-063).
   * - Origin present: it must be one of ALLOWED_ORIGINS. "null" (a sandboxed page or a
   *   privacy redirect) is not on the list, so it fails.
   * - Sec-Fetch-Site: cross-site is refused whatever the Origin says. Browsers set this
   *   header themselves and pages can't change it.
   * - No Origin at all: refused (fail closed), unless the browser says the request is
   *   same-origin through Sec-Fetch-Site. Every current browser sends Origin on POST, PUT
   *   and DELETE, so a missing one means an unusual client, and a state change with the
   *   user's cookie from an unknown client is exactly what CSRF is.
   * Reads (GET, HEAD, OPTIONS) change nothing and are not checked.
   */
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    const verdict = originVerdict(req.headers.origin, req.headers['sec-fetch-site'], config);
    if (verdict) return reply.code(403).send({ error: verdict });
  });

  /** Looks up the session cookie once per request and sets req.user. */
  app.addHook('preHandler', async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    req.user = token ? await userForToken(db, token) : null;
  });

  /** Unexpected errors: log and report the details, send the client a plain message. */
  app.setErrorHandler(async (err: Error & { statusCode?: number }, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) {
      // With its own text: without one, the log would repeat the uncleaned message.
      req.log.error({ err }, 'Unexpected error');
      // Sent before the answer: Vercel may pause this process right after it.
      await reportError(err, `${req.method} ${req.routeOptions.url ?? 'unknown route'}`);
    }
    return reply.code(status).send({ error: status >= 500 ? 'Something went wrong' : err.message });
  });

  app.get('/health', async () => ({ status: 'ok' }));
  authRoutes(app, db, config);
  syncRoutes(app, db);
  statsRoutes(app, db);

  return app;
}
