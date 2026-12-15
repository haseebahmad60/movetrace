import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyRequest } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { SESSION_COOKIE, userForToken } from './auth';
import type { Config } from './config';
import type { Db } from './db/client';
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
  const app = Fastify({ logger, bodyLimit: 2 * 1024 * 1024 });

  await app.register(cookie);
  // Global limit is generous; signup and login set their own stricter limit.
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    keyGenerator: (req) => clientIp(req, config.PROXY_SECRET),
  });

  app.decorateRequest('user', null);

  /**
   * CSRF defense, part 2 (part 1 is the SameSite=Lax cookie): a request that changes
   * data must come from one of our own pages. Browsers always send an Origin header on
   * such requests, and a page on another site can't fake it.
   */
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    const origin = req.headers.origin;
    if (origin && !config.ALLOWED_ORIGINS.includes(origin)) {
      return reply.code(403).send({ error: 'Request from an unknown origin' });
    }
  });

  /** Looks up the session cookie once per request and sets req.user. */
  app.addHook('preHandler', async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    req.user = token ? await userForToken(db, token) : null;
  });

  /** Unexpected errors: log the details, send the client a plain message. */
  app.setErrorHandler((err: { statusCode?: number; message: string }, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    void reply.code(status).send({ error: status >= 500 ? 'Something went wrong' : err.message });
  });

  app.get('/health', async () => ({ status: 'ok' }));
  authRoutes(app, db, config);
  syncRoutes(app, db);
  statsRoutes(app, db);

  return app;
}
