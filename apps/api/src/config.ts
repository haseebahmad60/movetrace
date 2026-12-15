import { z } from 'zod';

/**
 * Reads settings from environment variables and checks them once at startup.
 * If something is missing or wrong, the server refuses to start with a clear
 * message, instead of failing later in a confusing way.
 */
const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return envSchema.parse(env);
}
