import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { requireUser } from '../auth';
import type { Db } from '../db/client';

export function statsRoutes(app: FastifyInstance, db: Db) {
  /**
   * The plan's deja vu query: positions where this user went wrong in 3 or more games.
   * Written in plain SQL on purpose, so it reads exactly like the version in docs/plan.md.
   * The WHERE a.user_id = $1 is the authorization check.
   */
  app.get('/api/stats/repeated-mistakes', { preHandler: requireUser }, async (req) => {
    const result = (await db.execute(sql`
      SELECT m.position_key,
             COUNT(*)::int AS times_wrong,
             COUNT(DISTINCT m.game_id)::int AS games
      FROM mistakes m
      JOIN games g ON g.id = m.game_id
      JOIN chess_accounts a ON a.id = g.account_id
      WHERE a.user_id = ${req.user!.id} AND m.archived_at IS NULL
      GROUP BY m.position_key
      HAVING COUNT(DISTINCT m.game_id) >= 3
      ORDER BY times_wrong DESC
      LIMIT 20
    `)) as unknown as { rows: { position_key: string; times_wrong: number; games: number }[] };
    return { positions: result.rows };
  });
}
