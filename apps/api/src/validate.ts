import type { FastifyReply } from 'fastify';
import type { z } from 'zod';

/**
 * Checks a request body against a Zod schema. On failure, sends a 400 with a short list
 * of what was wrong (never a stack trace) and returns null.
 */
export function parseBody<T extends z.ZodType>(
  schema: T,
  body: unknown,
  reply: FastifyReply,
): z.infer<T> | null {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  void reply.code(400).send({
    error: 'Invalid request',
    issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  });
  return null;
}
