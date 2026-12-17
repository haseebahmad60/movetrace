import { and, eq, inArray, isNull, notInArray, sql, type AnyColumn } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DAILY_GOALS, MOTIFS } from '@movetrace/core';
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
  motifs: z.array(z.enum(MOTIFS as [string, ...string[]])).max(MOTIFS.length),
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
        /**
         * True when `mistakes` is the complete set from the game's latest analysis
         * (D-060). The server then archives its other mistakes of this game. Older
         * clients leave it out, and nothing is archived.
         */
        mistakesComplete: z.boolean().optional(),
      }),
    )
    .max(200),
});

/** Puzzle ids on the client look like "chesscom:<platform game id>:<ply>". */
const puzzleId = z.string().regex(/^chesscom:[^:]+:\d+$/, 'Unknown puzzle id format');

/**
 * The client's own id for a queued item (its IndexedDB key). Optional, so older clients
 * still work. When sent, the response lists which ids were saved and which were skipped,
 * so the client deletes exactly the saved ones and keeps the rest for a retry.
 */
const clientId = z.number().int().nonnegative().optional();

const progressBody = z.object({
  reviews: z
    .array(
      z.object({
        clientId,
        puzzleId,
        dueAt: z.number().int().positive(),
        intervalDays: z.number().int().min(0),
        ease: z.number().min(1).max(5),
        successStreak: z.number().int().min(0),
        retired: z.boolean(),
        /** When the client changed this review. An older state never overwrites a newer one. */
        updatedAt: z.number().int().positive().optional(),
      }),
    )
    .max(1000),
  attempts: z
    .array(
      z.object({
        clientId,
        puzzleId,
        solved: z.boolean(),
        secondsTaken: z.number().int().min(0).max(86_400),
        attemptedAt: z.number().int().positive(),
        moves: z.number().int().min(0).max(20).optional(),
        // The puzzle as it was at this attempt (D-074). Optional: older clients omit them.
        kind: z.enum(['blunder', 'mistake', 'missed_win']).optional(),
        length: z.number().int().min(1).max(20).optional(),
        usedHelp: z.boolean().optional(),
        puzzleRating: z.number().int().min(0).max(4000).optional(),
      }),
    )
    .max(1000),
});

/**
 * Fills the puzzle stamps (D-074) and moves a stored attempt lacks, from the same attempt
 * sent again. A value already stored is never changed: the first record wins.
 */
function stampFill(a: {
  moves?: number | undefined;
  kind?: 'blunder' | 'mistake' | 'missed_win' | undefined;
  length?: number | undefined;
  usedHelp?: boolean | undefined;
  puzzleRating?: number | undefined;
}) {
  const fill = <T>(column: AnyColumn, value: T | undefined) =>
    sql`coalesce(${column}, ${value ?? null})`;
  return {
    moves: fill(puzzleAttempts.moves, a.moves),
    kind: fill(puzzleAttempts.kind, a.kind),
    puzzleLength: fill(puzzleAttempts.puzzleLength, a.length),
    usedHelp: fill(puzzleAttempts.usedHelp, a.usedHelp),
    puzzleRating: fill(puzzleAttempts.puzzleRating, a.puzzleRating),
  };
}

export function syncRoutes(app: FastifyInstance, db: Db) {
  /**
   * Uploads games and their mistakes. Everything happens in one transaction: if any
   * row fails, nothing is saved, so the server never holds half a game.
   *
   * Reanalysis (D-060): when a game comes with `mistakesComplete`, the mistakes it lists
   * are the game's whole current set. Any other active mistake of that game is archived
   * (archived_at set), not deleted: its reviews and attempts stay as history, it stops
   * being a puzzle, and /sync/state no longer sends it to other devices. A mistake that
   * comes back in a later analysis is made active again.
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
      let archivedCount = 0;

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
            archivedAt: null,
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

        if (g.mistakesComplete) {
          const current = g.mistakes.map((m) => m.ply);
          const stale = await tx
            .update(mistakes)
            .set({ archivedAt: new Date() })
            .where(
              and(
                eq(mistakes.gameId, game!.id),
                isNull(mistakes.archivedAt),
                current.length ? notInArray(mistakes.ply, current) : undefined,
              ),
            )
            .returning({ id: mistakes.id });
          archivedCount += stale.length;
        }
      }
      return { games: body.games.length, mistakes: mistakeCount, archived: archivedCount };
    });

    return { saved: counts };
  });

  /**
   * Uploads puzzle review states and attempts. A puzzle the server doesn't know yet
   * (its game wasn't synced) is skipped, and its client id is listed in `skippedIds`, so
   * the client keeps it and retries after sending the game. A puzzle whose mistake is
   * archived (a newer analysis dropped it, D-060) is refused: nothing new is attached to
   * it, and its client id is listed in `rejectedIds`, so the client stops sending it. Everything else is in one
   * transaction: either all the saved items are stored, or the request fails and the
   * client keeps everything. Repeats are harmless: attempts are unique per user, puzzle
   * and time, and a review only replaces an older one.
   */
  app.post('/api/sync/progress', { preHandler: requireUser }, async (req, reply) => {
    const body = parseBody(progressBody, req.body, reply);
    if (!body) return;
    const userId = req.user!.id;

    const ids = [...new Set([...body.reviews, ...body.attempts].map((x) => x.puzzleId))];
    const mistakeIds = await resolvePuzzleIds(db, userId, ids);
    const savedIds: number[] = [];
    const skippedIds: number[] = [];
    const rejectedIds: number[] = [];
    let skipped = 0;
    let rejected = 0;
    /** Returns the mistake id to store against, or null after noting why not. */
    const target = (item: { clientId?: number | undefined; puzzleId: string }) => {
      const found = mistakeIds.get(item.puzzleId);
      if (found && !found.archived) return found.id;
      if (found) {
        rejected++;
        if (item.clientId !== undefined) rejectedIds.push(item.clientId);
      } else {
        skipped++;
        if (item.clientId !== undefined) skippedIds.push(item.clientId);
      }
      return null;
    };
    const saved = (item: { clientId?: number | undefined }) => {
      if (item.clientId !== undefined) savedIds.push(item.clientId);
    };

    await db.transaction(async (tx) => {
      for (const r of body.reviews) {
        const mistakeId = target(r);
        if (!mistakeId) continue;
        const values = {
          dueAt: new Date(r.dueAt),
          intervalDays: r.intervalDays,
          ease: r.ease,
          successStreak: r.successStreak,
          retired: r.retired,
          updatedAt: r.updatedAt ? new Date(r.updatedAt) : new Date(),
        };
        await tx
          .insert(puzzleReviews)
          .values({ userId, mistakeId, ...values })
          .onConflictDoUpdate({
            target: [puzzleReviews.userId, puzzleReviews.mistakeId],
            set: values,
            // A late sync from another device must not undo newer progress.
            setWhere: sql`${puzzleReviews.updatedAt} <= ${values.updatedAt.toISOString()}`,
          });
        saved(r);
      }
      for (const a of body.attempts) {
        // An attempt already stored on a puzzle that is archived now may still bring its
        // puzzle stamps (D-074): they fill the stored row's gaps. Nothing new is added.
        const archived = mistakeIds.get(a.puzzleId);
        if (archived?.archived) {
          const filled = await tx
            .update(puzzleAttempts)
            .set(stampFill(a))
            .where(
              and(
                eq(puzzleAttempts.userId, userId),
                eq(puzzleAttempts.mistakeId, archived.id),
                eq(puzzleAttempts.attemptedAt, new Date(a.attemptedAt)),
              ),
            )
            .returning({ id: puzzleAttempts.id });
          if (filled.length) {
            saved(a);
            continue;
          }
        }
        const mistakeId = target(a);
        if (!mistakeId) continue;
        await tx
          .insert(puzzleAttempts)
          .values({
            userId,
            mistakeId,
            solved: a.solved,
            secondsTaken: a.secondsTaken,
            attemptedAt: new Date(a.attemptedAt),
            moves: a.moves ?? null,
            kind: a.kind ?? null,
            puzzleLength: a.length ?? null,
            usedHelp: a.usedHelp ?? null,
            puzzleRating: a.puzzleRating ?? null,
          })
          // The same attempt again (a retry, or re-sent with its puzzle stamped, D-074):
          // fill in what the stored row lacks, never change what it already has.
          .onConflictDoUpdate({
            target: [puzzleAttempts.userId, puzzleAttempts.mistakeId, puzzleAttempts.attemptedAt],
            set: stampFill(a),
          });
        // Already stored counts as saved: the client can drop it from its queue.
        saved(a);
      }
    });

    return {
      saved: body.reviews.length + body.attempts.length - skipped - rejected,
      skipped,
      rejected,
      savedIds,
      skippedIds,
      rejectedIds,
    };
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
      .where(and(eq(chessAccounts.userId, userId), isNull(mistakes.archivedAt)))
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
      .where(and(eq(puzzleReviews.userId, userId), isNull(mistakes.archivedAt)));

    // Attempts come back too, so XP, streaks and achievements follow the user. Attempts
    // at archived puzzles are history and come back as well (D-060).
    const attemptRows = await db
      .select({
        platformGameId: games.platformGameId,
        ply: mistakes.ply,
        solved: puzzleAttempts.solved,
        secondsTaken: puzzleAttempts.secondsTaken,
        attemptedAt: puzzleAttempts.attemptedAt,
        moves: puzzleAttempts.moves,
        kind: puzzleAttempts.kind,
        puzzleLength: puzzleAttempts.puzzleLength,
        usedHelp: puzzleAttempts.usedHelp,
        puzzleRating: puzzleAttempts.puzzleRating,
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
        ...(a.moves !== null && { moves: a.moves }),
        ...(a.kind !== null && { kind: a.kind }),
        ...(a.puzzleLength !== null && { length: a.puzzleLength }),
        ...(a.usedHelp !== null && { usedHelp: a.usedHelp }),
        ...(a.puzzleRating !== null && { puzzleRating: a.puzzleRating }),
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
  const out = new Map<string, { id: string; archived: boolean }>();
  if (!ids.length) return out;
  const gameIds = [...new Set(ids.map((id) => id.split(':')[1]!))];
  const rows = await db
    .select({
      id: mistakes.id,
      ply: mistakes.ply,
      platformGameId: games.platformGameId,
      archivedAt: mistakes.archivedAt,
    })
    .from(mistakes)
    .innerJoin(games, eq(games.id, mistakes.gameId))
    .innerJoin(chessAccounts, eq(chessAccounts.id, games.accountId))
    .where(and(eq(chessAccounts.userId, userId), inArray(games.platformGameId, gameIds)));
  for (const r of rows)
    out.set(`chesscom:${r.platformGameId}:${r.ply}`, { id: r.id, archived: r.archivedAt !== null });
  return out;
}
