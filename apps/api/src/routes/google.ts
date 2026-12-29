import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { deleteAllSessions } from '../auth';
import type { Config } from '../config';
import type { Db } from '../db/client';
import { users } from '../db/schema';

/**
 * Sign in with Google, using the OAuth 2.0 "authorization code" flow (decision D-036).
 *
 * 1. /start sends the browser to Google with our client id, a random `state`, a `nonce` and
 *    the hash of a secret `verifier` (PKCE). All three are kept in a short-lived cookie.
 * 2. Google sends the browser back to /callback with a one-time `code` and the state.
 * 3. We check the state matches the cookie (so another site can't start this for you),
 *    send the verifier along (so a stolen code is useless without this browser's cookie),
 *    swap the code for an ID token directly with Google, and read the user's Google id
 *    and email from it.
 * 4. We find or create the user and start a normal session, as with a password.
 *
 * Everything runs on our server, so the web page loads no Google script. That matters:
 * the page is cross-origin isolated for Stockfish, which blocks most third-party scripts.
 */
const STATE_COOKIE = 'mt_google_state';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export interface GoogleProfile {
  sub: string;
  email: string;
}

/**
 * Reads the ID token Google's token endpoint returned. The token came straight from Google
 * over HTTPS, so OpenID Connect lets us skip checking its signature (spec section 3.1.3.7),
 * but we still check who issued it, who it is for, that it hasn't expired, that it was made for
 * this login (the nonce, D-544), and that Google verified the email.
 */
export function profileFromIdToken(
  idToken: string,
  clientId: string,
  nonce: string,
  now = Date.now(),
) {
  const part = idToken.split('.')[1];
  if (!part) return null;
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
  const issuerOk =
    claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  const fresh = typeof claims.exp === 'number' && claims.exp * 1000 > now;
  if (
    !issuerOk ||
    claims.aud !== clientId ||
    claims.nonce !== nonce ||
    !fresh ||
    claims.email_verified !== true
  )
    return null;
  if (typeof claims.sub !== 'string' || typeof claims.email !== 'string') return null;
  return { sub: claims.sub, email: claims.email.toLowerCase() } satisfies GoogleProfile;
}

export function googleRoutes(
  app: FastifyInstance,
  db: Db,
  config: Config,
  startSession: (reply: FastifyReply, userId: string) => Promise<void>,
) {
  const {
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: secret,
    GOOGLE_REDIRECT_URI: redirectUri,
  } = config;
  const enabled = Boolean(clientId && secret && redirectUri);

  /** The web app asks this to decide whether to show the Google button. */
  app.get('/api/auth/options', async () => ({ google: enabled }));

  if (!enabled) return;

  const limit = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };

  app.get('/api/auth/google/start', limit, async (_req, reply) => {
    const [state, verifier, nonce] = [0, 1, 2].map(() => randomBytes(32).toString('base64url')) as [
      string,
      string,
      string,
    ];
    reply.setCookie(STATE_COOKIE, [state, verifier, nonce].join('.'), {
      httpOnly: true,
      secure: config.COOKIE_SECURE,
      sameSite: 'lax', // sent on Google's top-level redirect back to us
      path: '/api/auth/google',
      maxAge: 600,
    });
    const url = new URL(AUTH_URL);
    url.search = new URLSearchParams({
      client_id: clientId!,
      redirect_uri: redirectUri!,
      response_type: 'code',
      scope: 'openid email',
      state,
      nonce,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return reply.redirect(url.toString());
  });

  app.get('/api/auth/google/callback', limit, async (req, reply) => {
    const { code, state } = req.query as { code?: string; state?: string };
    const [expected, verifier, nonce] = (req.cookies[STATE_COOKIE] ?? '').split('.');
    reply.clearCookie(STATE_COOKIE, { path: '/api/auth/google' });
    // Relative redirects, so the browser stays on the web app's address behind the proxy.
    const fail = (why: string) => reply.redirect(`/#/settings?error=${why}`);
    if (!code || !state || !verifier || !nonce || state !== expected) return fail('google-state');

    let profile: GoogleProfile | null = null;
    try {
      const res = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          code_verifier: verifier,
          client_id: clientId!,
          client_secret: secret!,
          redirect_uri: redirectUri!,
          grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json()) as { id_token?: string };
      if (res.ok && body.id_token) profile = profileFromIdToken(body.id_token, clientId!, nonce);
    } catch (err) {
      req.log.warn({ err }, 'Google token exchange failed');
    }
    if (!profile) return fail('google');

    // Same Google account as before, or an existing account with the same (verified) email,
    // or a new account without a password.
    let [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.googleSub, profile.sub));
    let passwordRemoved = false;
    if (!user) {
      // Sign-up doesn't check that an email is yours, so someone else may have made this
      // account and be waiting for its owner. Google just proved who the owner is: the old
      // password and every open login end here (D-450).
      user = await db.transaction(async (tx) => {
        const ofEmail = eq(users.email, profile.email);
        const [old] = await tx
          .select({ id: users.id, passwordHash: users.passwordHash })
          .from(users)
          .where(ofEmail)
          .for('update');
        if (!old) return undefined;
        await tx.update(users).set({ googleSub: profile.sub, passwordHash: null }).where(ofEmail);
        await deleteAllSessions(tx, old.id);
        passwordRemoved = old.passwordHash !== null;
        return { id: old.id };
      });
    }
    if (!user) {
      [user] = await db
        .insert(users)
        .values({ email: profile.email, googleSub: profile.sub })
        .returning({ id: users.id });
    }
    await startSession(reply, user!.id);
    return reply.redirect(
      `/#/settings?signed_in=google${passwordRemoved ? '&password=removed' : ''}`,
    );
  });
}
