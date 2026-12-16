import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DAILY_GOALS } from '@movetrace/core';
import { requireUser } from '../auth';
import type { Db } from '../db/client';
import {
  chessAccounts,
  games,
  mistakes,
  mistakeTags,
  puzzleAttempts,
  puzzleReviews,
  tags,
  users,
} from '../db/schema';
import { parseBody } from '../validate';

const settingsSchema = z.object({
  dailyGoal: z
    .number()
    .int()
    .refine((n) => (DAILY_GOALS as readonly number[]).includes(n), {
      message: `dailyGoal must be one of ${DAILY_GOALS.join(', ')}`,
    }),
});

const mistakeSchema = z.object({
  ply: z.number().int().min(0),
  fenBefore: z.string().min(10).max(100),
  playedUci: z.string().min(4).max(5),
  playedSan: z.string().min(2).max(10),
  bestUci: z.string().min(4).max(5),
  winBefore: z.number().min(0).max(100),
  winAfter: z.number().min(0).max(100),
  kind: z.enum(['blunder', 'mistake', 'missed_win']),
  phase: z.enum(['opening', 'middlegame', 'endgame']),
  clockSeconds: z.number().min(0).nullable(),
  positionKey: z.string().min(10).max(100),
  structureKey: z.string().min(7).max(80),
  motifs: z.array(z.enum(['hanging_piece', 'fork', 'missed_mate', 'back_rank'])).max(4),
});

const gamesBody = z.object({
  account: z.object({
    platform: z.literal('chesscom'),
    username: z.string().trim().toLowerCase().min(1).max(50),
  }),
  games: z
    .array(
      z.object({
        platformGameId: z.string().min(1).max(40),
        url: z.url().max(200),
        playedAt: z.number().int().positive(),
        timeControl: z.string().max(20),
        timeClass: z.enum(['bullet', 'blitz', 'rapid', 'daily']),
        color: z.enum(['white', 'black']),
        result: z.enum(['win', 'loss', 'draw']),
        opponent: z.string().max(50),
        openingEco: z.string().max(3).nullable(),
        analyzedAt: z.number().int().positive().nullable(),
        mistakes: z.array(mistakeSchema).max(100),
      }),
    )
    .max(200),
});

/** Puzzle ids on the client look like "chesscom:<platform game id>:<ply>". */
const puzzleId = z.string().regex(/^chesscom:[^:]+:\d+$/, 'Unknown puzzle id format');

const progressBody = z.object({
  reviews: z
    .array(
      z.object({
        puzzleId,
        dueAt: z.number().int().positive(),
        intervalDays: z.number().int().min(0),
        ease: z.number().min(1).max(5),
        successStreak: z.number().int().min(0),
        retired: z.boolean(),
      }),
    )
    .max(1000),
  attempts: z
    .array(
      z.object({
        puzzleId,
        solved: z.boolean(),
        secondsTaken: z.number().int().min(0).max(86_400),
        attemptedAt: z.number().int().positive(),
      }),
    )
    .max(1000),
});

export function syncRoutes(app: FastifyInstance, db: Db) {
  /**
   * Uploads games and their mistakes. Everything happens in one transaction: if any
   * row fails, nothing is saved, so the server never holds half a game.
   */
  app.post('/api/sync/games', { preHandler: requireUser }, async (req, reply) => {
    const body = parseBody(gamesBody, req.body, reply);
    if (!body) return;
    const userId = req.user!.id;

    const counts = await db.transaction(async (tx) => {
      const [account] = await tx
        .insert(chessAccounts)
        .values({ userId, platform: body.account.platform, username: body.account.username })
        .onConflictDoUpdate({
          target: [chessAccounts.userId, chessAccounts.platform, chessAccounts.username],
          set: { lastSyncedAt: new Date() },
        })
        .returning({ id: chessAccounts.id });

      const tagRows = await tx.select().from(tags);
      const tagId = new Map(tagRows.map((t) => [t.name, t.id]));
      let mistakeCount = 0;

      for (const g of body.games) {
        const fields = {
          url: g.url,
          playedAt: new Date(g.playedAt),
          timeControl: g.timeControl,
          timeClass: g.timeClass,
          color: g.color,
          result: g.result,
          opponent: g.opponent,
          openingEco: g.openingEco,
          analyzedAt: g.analyzedAt ? new Date(g.analyzedAt) : null,
        };
        const [game] = await tx
          .insert(games)
          .values({ accountId: account!.id, platformGameId: g.platformGameId, ...fields })
          .onConflictDoUpdate({ target: [games.accountId, games.platformGameId], set: fields })
          .returning({ id: games.id });

        for (const m of g.mistakes) {
          const values = {
            fenBefore: m.fenBefore,
            playedMove: m.playedUci,
            playedSan: m.playedSan,
            bestMove: m.bestUci,
            winPctBefore: m.winBefore,
            winPctAfter: m.winAfter,
            kind: m.kind,
            phase: m.phase,
            clockSeconds: m.clockSeconds,
            positionKey: m.positionKey,
            structureKey: m.structureKey,
          };
          const [row] = await tx
            .insert(mistakes)
            .values({ gameId: game!.id, ply: m.ply, ...values })
            .onConflictDoUpdate({ target: [mistakes.gameId, mistakes.ply], set: values })
            .returning({ id: mistakes.id });
          await tx.delete(mistakeTags).where(eq(mistakeTags.mistakeId, row!.id));
          const tagValues = m.motifs.map((name) => ({
            mistakeId: row!.id,
            tagId: tagId.get(name)!,
          }));
          if (tagValues.length) await tx.insert(mistakeTags).values(tagValues);
          mistakeCount++;
        }
      }
      return { games: body.games.length, mistakes: mistakeCount };
    });

    return { saved: counts };
  });

  /**
   * Uploads puzzle review states and attempts. A puzzle the server doesn't know yet
   * (its game wasn't synced) is skipped and counted, so the client can retry later.
   */
  app.post('/api/sync/progress', { preHandler: requireUser }, async (req, reply) => {
    const body = parseBody(progressBody, req.body, reply);
    if (!body) return;
    const userId = req.user!.id;

    const ids = [...new Set([...body.reviews, ...body.attempts].map((x) => x.puzzleId))];
    const mistakeIds = await resolvePuzzleIds(db, userId, ids);
    let skipped = 0;

    await db.transaction(async (tx) => {
      for (const r of body.reviews) {
        const mistakeId = mistakeIds.get(r.puzzleId);
        if (!mistakeId) {
          skipped++;
          continue;
        }
        const values = {
          dueAt: new Date(r.dueAt),
          intervalDays: r.intervalDays,
          ease: r.ease,
          successStreak: r.successStreak,
          retired: r.retired,
          updatedAt: new Date(),
        };
        await tx
          .insert(puzzleReviews)
          .values({ userId, mistakeId, ...values })
          .onConflictDoUpdate({
            target: [puzzleReviews.userId, puzzleReviews.mistakeId],
            set: values,
          });
      }
      for (const a of body.attempts) {
        const mistakeId = mistakeIds.get(a.puzzleId);
        if (!mistakeId) {
          skipped++;
          continue;
        }
        await tx
          .insert(puzzleAttempts)
          .values({
            userId,
            mistakeId,
            solved: a.solved,
            secondsTaken: a.secondsTaken,
            attemptedAt: new Date(a.attemptedAt),
          })
          .onConflictDoNothing();
      }
    });

    return { saved: body.reviews.length + body.attempts.length - skipped, skipped };
  });

  /** Everything a fresh browser needs to restore the user's progress. */
  app.get('/api/sync/state', { preHandler: requireUser }, async (req) => {
    const userId = req.user!.id;
    const accounts = await db
      .select({ platform: chessAccounts.platform, username: chessAccounts.username })
      .from(chessAccounts)
      .where(eq(chessAccounts.userId, userId));

    const mistakeRows = await db
      .select({
        mistakeId: mistakes.id,
        platformGameId: games.platformGameId,
        ply: mistakes.ply,
        fenBefore: mistakes.fenBefore,
        playedUci: mistakes.playedMove,
        playedSan: mistakes.playedSan,
        bestUci: mistakes.bestMove,
        winBefore: mistakes.winPctBefore,
        winAfter: mistakes.winPctAfter,
        kind: mistakes.kind,
        phase: mistakes.phase,
        clockSeconds: mistakes.clockSeconds,
        positionKey: mistakes.positionKey,
        structureKey: mistakes.structureKey,
        motifs: sql<
          string[]
        >`coalesce(array_agg(${tags.name}) filter (where ${tags.name} is not null), '{}')`,
      })
      .from(mistakes)
      .innerJoin(games, eq(games.id, mistakes.gameId))
      .innerJoin(chessAccounts, eq(chessAccounts.id, games.accountId))
      .leftJoin(mistakeTags, eq(mistakeTags.mistakeId, mistakes.id))
      .leftJoin(tags, eq(tags.id, mistakeTags.tagId))
      .where(eq(chessAccounts.userId, userId))
      .groupBy(mistakes.id, games.platformGameId);

    const reviewRows = await db
      .select({
        platformGameId: games.platformGameId,
        ply: mistakes.ply,
        dueAt: puzzleReviews.dueAt,
        intervalDays: puzzleReviews.intervalDays,
        ease: puzzleReviews.ease,
        successStreak: puzzleReviews.successStreak,
        retired: puzzleReviews.retired,
      })
      .from(puzzleReviews)
      .innerJoin(mistakes, eq(mistakes.id, puzzleReviews.mistakeId))
      .innerJoin(games, eq(games.id, mistakes.gameId))
      .where(eq(puzzleReviews.userId, userId));

    // Attempts come back too, so XP, streaks and achievements follow the user.
    const attemptRows = await db
      .select({
        platformGameId: games.platformGameId,
        ply: mistakes.ply,
        solved: puzzleAttempts.solved,
        secondsTaken: puzzleAttempts.secondsTaken,
        attemptedAt: puzzleAttempts.attemptedAt,
      })
      .from(puzzleAttempts)
      .innerJoin(mistakes, eq(mistakes.id, puzzleAttempts.mistakeId))
      .innerJoin(games, eq(games.id, mistakes.gameId))
      .where(eq(puzzleAttempts.userId, userId));

    const [settings] = await db
      .select({ dailyGoal: users.dailyGoal })
      .from(users)
      .where(eq(users.id, userId));

    return {
      settings,
      attempts: attemptRows.map((a) => ({
        puzzleId: `chesscom:${a.platformGameId}:${a.ply}`,
        solved: a.solved,
        secondsTaken: a.secondsTaken,
        attemptedAt: a.attemptedAt.getTime(),
      })),
      accounts,
      mistakes: mistakeRows.map(({ mistakeId: _id, ...m }) => ({
        ...m,
        gameId: `chesscom:${m.platformGameId}`,
      })),
      reviews: reviewRows.map((r) => ({
        puzzleId: `chesscom:${r.platformGameId}:${r.ply}`,
        dueAt: r.dueAt.getTime(),
        intervalDays: r.intervalDays,
        ease: r.ease,
        successStreak: r.successStreak,
        retired: r.retired,
      })),
    };
  });

  /** Saves user settings. Only the daily goal so far. */
  app.put('/api/settings', { preHandler: requireUser }, async (req, reply) => {
    const body = parseBody(settingsSchema, req.body, reply);
    if (!body) return;
    await db.update(users).set({ dailyGoal: body.dailyGoal }).where(eq(users.id, req.user!.id));
    return reply.code(204).send();
  });
}

/**
 * Turns client puzzle ids into server mistake ids, only for this user's games.
 * The ownership check is the join on chess_accounts.user_id: another user's game id
 * simply finds nothing.
 */
async function resolvePuzzleIds(db: Db, userId: string, ids: string[]) {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const gameIds = [...new Set(ids.map((id) => id.split(':')[1]!))];
  const rows = await db
    .select({ id: mistakes.id, ply: mistakes.ply, platformGameId: games.platformGameId })
    .from(mistakes)
    .innerJoin(games, eq(games.id, mistakes.gameId))
    .innerJoin(chessAccounts, eq(chessAccounts.id, games.accountId))
    .where(and(eq(chessAccounts.userId, userId), inArray(games.platformGameId, gameIds)));
  for (const r of rows) out.set(`chesscom:${r.platformGameId}:${r.ply}`, r.id);
  return out;
}
