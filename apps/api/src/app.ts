import Fastify from 'fastify';

/**
 * Builds the Fastify app without starting it.
 *
 * Keeping "build" and "listen" apart lets tests call routes with app.inject(),
 * which sends a fake request straight into Fastify. No port, no network.
 */
export function buildApp(options: { logger?: boolean } = {}) {
  const app = Fastify({ logger: options.logger ?? false });

  app.get('/health', async () => ({ status: 'ok' }));

  return app;
}
