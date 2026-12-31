import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { PackedPosition } from '@movetrace/core';
import { packedPosition } from '../analyses';
import { requireUser } from '../auth';
import type { Db } from '../db/client';
import { repeatedPositions } from '../db/schema';
import { roomFor, type Limits } from '../limits';
import { parseBody } from '../validate';
import { nextRevision } from './sync';

/*
 * What the engine says about the positions a player repeats, on every device (D-631, learn note
 * 129). One device searches them, and the others take the answers from here. Nobody asks for a
 * single position, so an upload is one packed row, and a device goes on after the last one it has.
 */

/** Positions in one upload, and in one answer: that is about 500 KB. */
const MOST = 1_000;
const PAGE = 5_000;

/** A FEN without its two counters, as `positionKey` in core writes it. */
const positionKey = z
  .string()
  .max(90)
  .regex(/^[pnbrqkPNBRQK1-8/]{17,71} [wb] (-|[KQkq]{1,4}) (-|[a-h][36])$/);

const uploadSchema = z.object({
  depth: z.number().int().min(1).max(100),
  positions: z
    .array(z.tuple([positionKey, packedPosition]))
    .min(1)
    .max(MOST),
});

const readSchema = z.object({
  depth: z.coerce.number().int().min(1).max(100),
  /** The last upload that the device has. */
  after: z.coerce.number().int().min(0).max(2_147_483_647),
});

export function repeatsRoutes(app: FastifyInstance, db: Db, limits: Limits) {
  /** Without room the answers aren't kept. That is no error: every device can find them itself. */
  app.post('/api/sync/repeats', { onRequest: requireUser }, async (req, reply) => {
    const body = parseBody(uploadSchema, req.body, reply);
    if (!body) return;
    const userId = req.user!.id;
    const data = deflateRawSync(JSON.stringify(body.positions));
    await db.transaction(async (tx) => {
      const revision = await nextRevision(tx, userId);
      const room = await roomFor(tx, repeatedPositions, userId, limits.repeatBytes, limits);
      if (data.length > room) return;
      const count = body.positions.length;
      await tx
        .insert(repeatedPositions)
        .values({ userId, revision, depth: body.depth, count, data });
    });
    return reply.code(204).send();
  });

  /** The next uploads after the one a device has, as many as fit in one answer. */
  app.get('/api/sync/repeats', { onRequest: requireUser }, async (req, reply) => {
    const query = parseBody(readSchema, req.query, reply);
    if (!query) return;
    const next = db
      .select({
        revision: repeatedPositions.revision,
        data: repeatedPositions.data,
        // An upload is never cut in two: `before` is what the earlier ones hold.
        before:
          sql<number>`(sum(${repeatedPositions.count}) OVER (ORDER BY ${repeatedPositions.revision}) - ${repeatedPositions.count})::int`.as(
            'before',
          ),
      })
      .from(repeatedPositions)
      .where(
        and(
          eq(repeatedPositions.userId, req.user!.id),
          eq(repeatedPositions.depth, query.depth),
          gt(repeatedPositions.revision, query.after),
        ),
      )
      .as('next');
    const rows = await db
      .select()
      .from(next)
      .where(sql`${next.before} <= ${PAGE - MOST}`)
      .orderBy(asc(next.revision));
    return {
      positions: rows.flatMap(
        (r) => JSON.parse(inflateRawSync(r.data).toString('utf8')) as [string, PackedPosition][],
      ),
      after: rows.at(-1)?.revision ?? query.after,
    };
  });
}
