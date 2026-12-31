import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyRequest } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { isIPv6 } from 'node:net';
import { SESSION_COOKIE, userForToken } from './auth';
import type { Config } from './config';
import type { Db } from './db/client';
import { reportError, safeError } from './errors';
import { LIMITS, type Limits } from './limits';
import { isRefusal, ProbeGuard } from './probes';
import { rateLimitStore } from './rate-limit';
import { authRoutes } from './routes/auth';
import { reminderRoutes } from './routes/reminder';
import { statsRoutes } from './routes/stats';
import { repeatsRoutes } from './routes/repeats';
import { syncRoutes } from './routes/sync';

/**
 * The user's IP address, for rate limiting. In production every request arrives through
 * the Cloudflare Pages proxy, so req.ip is Cloudflare's address, the same for everyone.
 * The proxy sends the real address in x-client-ip, plus a shared secret. We only believe
 * x-client-ip when the secret matches; anyone calling the API directly could fake it.
 */
export function clientIp(req: FastifyRequest, proxySecret: string | undefined): string {
  const ip = req.headers['x-client-ip'];
  return typeof ip === 'string' && ip && fromProxy(req, proxySecret) ? ip : req.ip;
}

/** Did this request come through our own site? Only its proxy knows the secret. */
export function fromProxy(req: FastifyRequest, proxySecret: string | undefined): boolean {
  const sent = req.headers['x-proxy-secret'];
  if (!proxySecret || typeof sent !== 'string') return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(proxySecret);
  // timingSafeEqual takes the same time however many characters match, so an attacker
  // can't guess the secret one character at a time by measuring response times.
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Whom an address counts as, for the limits (D-451). An IPv4 address is one visitor. With IPv6
 * every home and every rented server gets at least a /64: billions of addresses that share
 * the first four groups. Counting each one would mean no limit at all.
 */
export function rateLimitKey(ip: string): string {
  if (!isIPv6(ip)) return ip;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1]!;
  // "::" stands for as many zero groups as are missing.
  const [head = '', tail = ''] = ip.split('%')[0]!.toLowerCase().split('::');
  const first = head ? head.split(':') : [];
  const last = tail ? tail.split(':') : [];
  const zeros = Array<string>(Math.max(0, 8 - first.length - last.length)).fill('0');
  const groups = [...first, ...zeros, ...last].slice(0, 4);
  return `${groups.map((g) => parseInt(g, 16).toString(16)).join(':')}::/64`;
}

/** What Postgres says about text with a zero byte in it. Only a hand-made request has one. */
const BAD_TEXT = new Set(['22021', '22P05']);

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
  /** Smaller in tests. */
  limits?: Limits;
}

/**
 * Builds the Fastify app without starting it.
 *
 * Keeping "build" and "listen" apart lets tests call routes with app.inject(),
 * which sends a fake request straight into Fastify. No port, no network.
 * The database is passed in, so tests can give it an in-memory PGlite database.
 */
export async function buildApp({ db, config, logger = false, limits = LIMITS }: AppDeps) {
  const app = Fastify({
    // A failed query's message holds its values (an email, say): keep those out of the logs.
    // The address is logged without its query: Google's one-time login code comes in one.
    logger: logger && {
      serializers: {
        err: safeError,
        req: (req: { method: string; url: string }) => ({
          method: req.method,
          url: req.url.split('?')[0],
        }),
      },
    },
    bodyLimit: 2 * 1024 * 1024,
  });

  const visitor = (req: FastifyRequest) => rateLimitKey(clientIp(req, config.PROXY_SECRET));
  const probes = new ProbeGuard();

  /**
   * The side doors (D-540). The API has an address of its own, and there Cloudflare's
   * protection and the real IP address are missing. So with a secret set, it only answers our
   * own site. Then the pause for addresses that try things out (D-541). Both come before
   * anything that costs time.
   */
  app.addHook('onRequest', async (req, reply) => {
    if (req.routeOptions.url === '/health') return;
    if (config.PROXY_SECRET && !fromProxy(req, config.PROXY_SECRET))
      return reply.code(403).send({ error: 'Please use the Movetrace website' });
    const wait = probes.secondsLeft(visitor(req));
    if (wait)
      return reply
        .code(429)
        .header('retry-after', wait)
        .send({ error: 'Too many wrong requests. Please try again later.' });
  });
  app.addHook('onResponse', async (req, reply) => {
    if (isRefusal(reply.statusCode)) probes.refused(visitor(req));
  });

  await app.register(cookie);
  // Global limit is generous; signup and login set their own stricter limit.
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    keyGenerator: visitor,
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

  /**
   * Answers are private data, never pages (D-452): no cache may keep them, no site may show
   * them in a frame, and a browser must not guess that one is HTML and run it.
   */
  app.addHook('onSend', async (_req, reply) => {
    reply.headers({
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
    });
  });

  /**
   * Looks up the session cookie once per request and sets req.user. Before the body is read, so
   * a stranger can't make us read megabytes (D-540).
   */
  app.addHook('onRequest', async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    req.user = token ? await userForToken(db, token) : null;
  });

  /** Unexpected errors: log and report the details, send the client a plain message. */
  app.setErrorHandler(async (err: Error & { statusCode?: number }, req, reply) => {
    const { code } = (err.cause ?? err) as { code?: string };
    if (code && BAD_TEXT.has(code)) return reply.code(400).send({ error: 'Invalid request' });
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
  authRoutes(app, db, config, limits);
  syncRoutes(app, db, limits);
  repeatsRoutes(app, db, limits);
  statsRoutes(app, db);
  reminderRoutes(app, db, config);

  return app;
}
