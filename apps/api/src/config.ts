import { z } from 'zod';

/**
 * Reads settings from environment variables and checks them once at startup.
 * If something is missing or wrong, the server refuses to start with a clear
 * message, instead of failing later in a confusing way.
 */
const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required (see apps/api/.env.example)'),
  /** Comma-separated origins allowed to send state-changing requests (CSRF check). */
  ALLOWED_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://localhost:4173')
    .transform((s) =>
      s
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  /**
   * Send cookies only over HTTPS. On unless switched off, so a host where nobody sets it is
   * safe (D-264). Browsers treat http://localhost as secure, except Safari: .env.example
   * switches it off for local work.
   */
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  SESSION_DAYS: z.coerce.number().int().positive().default(30),
  /**
   * Shared secret between the Cloudflare Pages proxy and the API. When a request carries
   * it, the API trusts the proxy's x-client-ip header for rate limiting. Without it,
   * every user would share the proxy's IP address, and so one rate limit.
   */
  PROXY_SECRET: z.string().min(16, 'PROXY_SECRET must be at least 16 characters').optional(),
  /**
   * Sign in with Google (decision D-036). All three must be set, or the Google button is
   * hidden. The redirect URI is the web app's address + /api/auth/google/callback, and must
   * be listed exactly like that in the Google Cloud console.
   */
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  GOOGLE_REDIRECT_URI: z.url().optional(),
  /** Ask "Have I Been Pwned" about new passwords (D-542). Off in tests. */
  CHECK_LEAKED_PASSWORDS: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  /** Where error reports go (D-200). Not set: errors are only logged. Read by errors.ts. */
  SENTRY_DSN: z.url().optional(),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return envSchema.parse(env);
}
