import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  ne,
  notExists,
  notInArray,
  sql,
  type AnyColumn,
  type SQL,
} from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  DAILY_GOALS,
  GOOD_MOVES_SEARCHED,
  LINE_LENGTH,
  mergeReviews,
  MOTIFS,
  sideToMove,
  type ReviewState,
} from '@movetrace/core';
import { analysisSchema, pack, unpack } from '../analyses';
import { requireUser } from '../auth';
import type { Db } from '../db/client';
import {
  chessAccounts,
  gameAnalyses,
  games,
  mistakes,
  mistakeTags,
  puzzleAttempts,
  puzzleReviews,
  syncRevision,
  tags,
  users,
} from '../db/schema';
import type { Limits } from '../limits';
import { byKind, changedResults, forgetWonBacks, resultsSchema, saveResults } from '../results';
import { millis, parseBody } from '../validate';

const settingsSchema = z.object({
  dailyGoal: z
    .number()
    .int()
    .refine((n) => (DAILY_GOALS as readonly number[]).includes(n), {
      message: `dailyGoal must be one of ${DAILY_GOALS.join(', ')}`,
    }),
});

const engineLine = z.array(z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/)).max(LINE_LENGTH);

const mistakeSchema = z.object({
  ply: z.number().int().min(0).max(2_000),
  fenBefore: z.string().min(10).max(100),
  playedUci: z.string().min(4).max(5),
  playedSan: z.string().min(2).max(10),
  bestUci: z.string().min(4).max(5),
  winBefore: z.number().min(0).max(100),
  winAfter: z.number().min(0).max(100),
  kind: z.enum(['blunder', 'mistake', 'missed_win']),
  phase: z.enum(['opening', 'middlegame', 'endgame']),
  clockSeconds: z.number().min(0).nullable(),
  /** Older clients leave it out (D-271). */
  clockBefore: z.number().min(0).nullable().optional(),
  positionKey: z.string().min(10).max(100),
  structureKey: z.string().min(7).max(80),
  motifs: z.array(z.enum(MOTIFS as [string, ...string[]])).max(MOTIFS.length),
  // Older clients leave these out (D-278).
  bestLine: engineLine.optional(),
  refutationLine: engineLine.optional(),
  drawnBy: z.enum(['repetition', 'fifty_moves']).optional(),
  /** Missing until a device has counted them (D-614). */
  goodMoves: z.number().int().min(1).max(GOOD_MOVES_SEARCHED).optional(),
});

const username = z.string().trim().toLowerCase().min(1).max(50);
const accountParams = z.object({ username });

const gamesBody = z.object({
  account: z.object({ platform: z.literal('chesscom'), username }),
  games: z
    .array(
      z.object({
        platformGameId: z.string().min(1).max(40),
        // Shown as a link, so never "javascript:".
        url: z.url({ protocol: /^https$/ }).max(200),
        playedAt: millis,
        timeControl: z.string().max(20),
        timeClass: z.enum(['bullet', 'blitz', 'rapid', 'daily']),
        color: z.enum(['white', 'black']),
        result: z.enum(['win', 'loss', 'draw']),
        opponent: z.string().max(50),
        openingEco: z.string().max(3).nullable(),
        analyzedAt: millis.nullable(),
        mistakes: z.array(mistakeSchema).max(100),
        /**
         * True when `mistakes` is the complete set from the game's latest analysis
         * (D-060). The server then archives its other mistakes of this game. Older
         * clients leave it out, and nothing is archived.
         */
        mistakesComplete: z.boolean().optional(),
        /** What the engine said, for the player's other devices (D-612). */
        analysis: analysisSchema.optional(),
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
  /** A random id the browser made for itself. Older clients leave it out (D-261). */
  device: z.uuid().optional(),
  reviews: z
    .array(
      z.object({
        clientId,
        puzzleId,
        dueAt: millis,
        intervalDays: z.number().int().min(0).max(1_000_000),
        ease: z.number().min(1).max(5),
        successStreak: z.number().int().min(0).max(1_000_000),
        retired: z.boolean(),
        /** The server's revision this state was built on. Missing: none was seen yet. */
        baseRevision: z.number().int().nonnegative().optional(),
        /** The device's clock. Only decides for older clients and rows (D-261). */
        updatedAt: millis.optional(),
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
        attemptedAt: millis,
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

/**
 * Starts an upload: locks the user's row and takes the next revision (D-260). The lock
 * makes one user's uploads take turns, so their revisions become visible in order. Without
 * it a device could read revision 8, miss a 7 that is saved a moment later, and never ask
 * for it again.
 */
async function nextRevision(tx: Pick<Db, 'select' | 'execute'>, userId: string): Promise<number> {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('no key update');
  const res = (await tx.execute(
    sql`SELECT nextval(${syncRevision.seqName!}::regclass)::int AS revision`,
  )) as unknown as { rows: { revision: number }[] };
  return res.rows[0]!.revision;
}

type StoredReview = typeof puzzleReviews.$inferSelect;

/**
 * Decides between the review the server has and the one a device sent (D-261):
 * - 'sent': the device built on exactly this version, or this version is its own (then it
 *   knew it, even if our last answer got lost). It goes on from there.
 * - a merged state: both devices went on from an older version. See mergeReviews.
 * - 'stored': keep what is here. Only for older clients and for rows from before revisions,
 *   where the time on the device is all there is to compare.
 */
export function settleReview(
  stored: StoredReview | undefined,
  sent: ReviewState & { baseRevision?: number | undefined; updatedAt: number },
  device: string | undefined,
): 'sent' | 'stored' | ReviewState {
  if (!stored) return 'sent';
  if (!device || (sent.baseRevision === undefined && stored.revision === 0))
    return sent.updatedAt >= stored.updatedAt.getTime() ? 'sent' : 'stored';
  if (sent.baseRevision === stored.revision || stored.writer === device) return 'sent';
  return mergeReviews(toReviewState(sent.puzzleId, stored), sent);
}

function toReviewState(
  puzzleId: string,
  r: Pick<StoredReview, 'dueAt' | 'intervalDays' | 'ease' | 'successStreak' | 'retired'>,
): ReviewState {
  return {
    puzzleId,
    dueAt: r.dueAt.getTime(),
    intervalDays: r.intervalDays,
    ease: r.ease,
    successStreak: r.successStreak,
    retired: r.retired,
  };
}

const puzzleIdOf = (r: { platformGameId: string; ply: number }) =>
  `chesscom:${r.platformGameId}:${r.ply}`;

/** The revision and id of the last row a device has seen in one table. */
type Position = [revision: number, id: string];
/** Before the first row. Rows from before revisions have revision 0, so it starts below. */
const START: Position = [-1, '00000000-0000-0000-0000-000000000000'];

const position = z.tuple([z.number().int().min(-1).max(2_147_483_647), z.uuid()]);
const cursorSchema = z.object({
  userId: z.string(),
  mistakes: position,
  reviews: position,
  attempts: position,
  /** Cursors from before D-612 don't have it. */
  analyses: position.default(START),
  /** Only a revision: a page always has all of them (D-629). Older cursors don't have it. */
  results: z.number().int().min(0).max(2_147_483_647).default(0),
});
type Cursor = z.infer<typeof cursorSchema>;

const changesQuery = z.object({
  cursor: z.string().max(1000).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(1000),
  /** "1" adds `total`: how many rows are left. */
  count: z.literal('1').optional(),
  /** "1" also gives mistakes that a newer analysis dropped since the cursor (D-273). */
  archived: z.literal('1').optional(),
  /** "1" also tells which games have an analysis here (D-612). */
  analyses: z.literal('1').optional(),
  /** "1" also gives drills, games won back, Lichess puzzles and ratings (D-629). */
  results: z.literal('1').optional(),
});

/** Which analyses to send, as "id,id,id". */
const analysesQuery = z.object({
  games: z
    .string()
    .max(5000)
    .transform((s) => s.split(','))
    .pipe(z.array(z.string().min(1).max(40)).max(100)),
});

function writeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c)).toString('base64url');
}

/**
 * An unreadable cursor, or one from another account used in the same browser, means
 * starting over. That is always safe: a browser skips what it already has.
 */
function readCursor(text: string | undefined, userId: string): Cursor {
  const start: Cursor = {
    userId,
    mistakes: START,
    reviews: START,
    attempts: START,
    analyses: START,
    results: 0,
  };
  if (!text) return start;
  try {
    const c = cursorSchema.parse(JSON.parse(Buffer.from(text, 'base64url').toString('utf8')));
    return c.userId === userId ? c : start;
  } catch {
    return start;
  }
}

/** "This row comes after that position", in the order the pages are read. */
const after = (table: { revision: AnyColumn; id: AnyColumn }, [revision, id]: Position): SQL =>
  sql`(${table.revision}, ${table.id}) > (${revision}::int, ${id}::uuid)`;

/** The user's active mistakes after a position, with their tactic names. */
function selectMistakes(db: Pick<Db, 'select'>, where: SQL | undefined) {
  return db
    .select({
      id: mistakes.id,
      revision: mistakes.revision,
      platformGameId: games.platformGameId,
      // Which of the player's accounts it is from (D-361).
      account: chessAccounts.username,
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
      clockBefore: mistakes.clockBefore,
      analyzedAt: games.analyzedAt,
      archivedAt: mistakes.archivedAt,
      positionKey: mistakes.positionKey,
      structureKey: mistakes.structureKey,
      bestLine: mistakes.bestLine,
      refutationLine: mistakes.refutationLine,
      drawnBy: mistakes.drawnBy,
      goodMoves: mistakes.goodMoves,
      // A subquery, not a join: it runs only for the rows of the page.
      motifs: sql<string[]>`array(
        SELECT ${tags.name} FROM ${mistakeTags}
        JOIN ${tags} ON ${tags.id} = ${mistakeTags.tagId}
        WHERE ${mistakeTags.mistakeId} = ${mistakes.id} ORDER BY ${tags.id})`,
    })
    .from(mistakes)
    .innerJoin(games, eq(games.id, mistakes.gameId))
    .innerJoin(chessAccounts, eq(chessAccounts.id, games.accountId))
    .where(where)
    .orderBy(asc(mistakes.revision), asc(mistakes.id))
    .$dynamic();
}

/** The user's mistakes after a position. A new browser has nothing to take away. */
const changedMistakes = (userId: string, from: Position, archived = false) =>
  and(
    eq(chessAccounts.userId, userId),
    archived && from[0] >= 0 ? undefined : isNull(mistakes.archivedAt),
    after(mistakes, from),
  );

function selectReviews(db: Db, userId: string, from: Position) {
  return db
    .select({
      id: puzzleReviews.id,
      revision: puzzleReviews.revision,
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
    .where(
      and(
        eq(puzzleReviews.userId, userId),
        isNull(mistakes.archivedAt),
        after(puzzleReviews, from),
      ),
    )
    .orderBy(asc(puzzleReviews.revision), asc(puzzleReviews.id))
    .$dynamic();
}

/**
 * Attempts come back too, so XP, streaks and achievements follow the user. Attempts at
 * archived puzzles are history and come back as well (D-060).
 */
function selectAttempts(db: Db, userId: string, from: Position) {
  return db
    .select({
      id: puzzleAttempts.id,
      revision: puzzleAttempts.revision,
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
    .where(and(eq(puzzleAttempts.userId, userId), after(puzzleAttempts, from)))
    .orderBy(asc(puzzleAttempts.revision), asc(puzzleAttempts.id))
    .$dynamic();
}

/**
 * Which games have an analysis on the server, and from when. Not the analyses themselves: a
 * device often has them already, or doesn't have the game.
 */
function selectAnalyses(db: Db, userId: string, from: Position) {
  return db
    .select({
      id: gameAnalyses.gameId,
      revision: gameAnalyses.revision,
      account: chessAccounts.username,
      platformGameId: games.platformGameId,
      analyzedAt: gameAnalyses.analyzedAt,
    })
    .from(gameAnalyses)
    .innerJoin(games, eq(games.id, gameAnalyses.gameId))
    .innerJoin(chessAccounts, eq(chessAccounts.id, games.accountId))
    .where(changedAnalyses(userId, from))
    .orderBy(asc(gameAnalyses.revision), asc(gameAnalyses.gameId))
    .$dynamic();
}

const changedAnalyses = (userId: string, from: Position) =>
  and(
    eq(gameAnalyses.userId, userId),
    after({ revision: gameAnalyses.revision, id: gameAnalyses.gameId }, from),
  );

function toClientMistake({
  id: _id,
  revision: _revision,
  analyzedAt: _analyzedAt,
  archivedAt: _archivedAt,
  bestLine,
  refutationLine,
  drawnBy,
  goodMoves,
  ...m
}: Awaited<ReturnType<typeof selectMistakes>>[number]) {
  return {
    ...m,
    gameId: `chesscom:${m.platformGameId}`,
    ...(bestLine && { bestLine: bestLine.split(' ') }),
    ...(refutationLine && { refutationLine: refutationLine.split(' ') }),
    ...(drawnBy && { drawnBy }),
    ...(goodMoves && { goodMoves }),
  };
}

function toClientAttempt(a: Awaited<ReturnType<typeof selectAttempts>>[number]) {
  return {
    puzzleId: puzzleIdOf(a),
    solved: a.solved,
    secondsTaken: a.secondsTaken,
    attemptedAt: a.attemptedAt.getTime(),
    ...(a.moves !== null && { moves: a.moves }),
    ...(a.kind !== null && { kind: a.kind }),
    ...(a.puzzleLength !== null && { length: a.puzzleLength }),
    ...(a.usedHelp !== null && { usedHelp: a.usedHelp }),
    ...(a.puzzleRating !== null && { puzzleRating: a.puzzleRating }),
  };
}

/** The small things that go with every page. */
async function accountState(db: Db, userId: string) {
  const accounts = await db
    .select({ platform: chessAccounts.platform, username: chessAccounts.username })
    .from(chessAccounts)
    .where(and(eq(chessAccounts.userId, userId), isNull(chessAccounts.removedAt)));
  const [settings] = await db
    .select({ dailyGoal: users.dailyGoal })
    .from(users)
    .where(eq(users.id, userId));
  return { accounts, settings };
}

async function countChanges(
  db: Db,
  userId: string,
  from: Cursor,
  archived: boolean,
  analyses: boolean,
): Promise<number> {
  const count = sql<number>`count(*)::int`;
  const [m] = await db
    .select({ n: count })
    .from(mistakes)
    .innerJoin(games, eq(games.id, mistakes.gameId))
    .innerJoin(chessAccounts, eq(chessAccounts.id, games.accountId))
    .where(changedMistakes(userId, from.mistakes, archived));
  const [r] = await db
    .select({ n: count })
    .from(puzzleReviews)
    .innerJoin(mistakes, eq(mistakes.id, puzzleReviews.mistakeId))
    .where(
      and(
        eq(puzzleReviews.userId, userId),
        isNull(mistakes.archivedAt),
        after(puzzleReviews, from.reviews),
      ),
    );
  const [a] = await db
    .select({ n: count })
    .from(puzzleAttempts)
    .where(and(eq(puzzleAttempts.userId, userId), after(puzzleAttempts, from.attempts)));
  const e = analyses ? await db.$count(gameAnalyses, changedAnalyses(userId, from.analyses)) : 0;
  return m!.n + r!.n + a!.n + e;
}

async function storedByUser(tx: Pick<Db, '$count'>, userId: string) {
  const accounts = sql`(SELECT ${chessAccounts.id} FROM ${chessAccounts} WHERE ${chessAccounts.userId} = ${userId})`;
  const ofUser = sql`${games.accountId} IN ${accounts}`;
  return {
    accounts: await tx.$count(chessAccounts, eq(chessAccounts.userId, userId)),
    games: await tx.$count(games, ofUser),
    mistakes: await tx.$count(
      mistakes,
      sql`${mistakes.gameId} IN (SELECT ${games.id} FROM ${games} WHERE ${ofUser})`,
    ),
  };
}

/**
 * How many more bytes of engine results this user may store. None when the free database is
 * nearly full: puzzles and progress need the room, and a device can analyze a game itself.
 */
async function roomForAnalyses(tx: Pick<Db, 'select'>, userId: string, limits: Limits) {
  const [row] = await tx
    .select({
      used: sql<number>`coalesce(sum(octet_length(${gameAnalyses.data})), 0)::int`,
      full: sql<boolean>`pg_database_size(current_database()) > ${limits.databaseBytes}`,
    })
    .from(gameAnalyses)
    .where(eq(gameAnalyses.userId, userId));
  return row!.full ? 0 : limits.analysisBytes - row!.used;
}

const FULL = { error: 'Your account is full, so nothing more can be saved in it.' };

export function syncRoutes(app: FastifyInstance, db: Db, limits: Limits) {
  /**
   * Uploads games and their mistakes. Everything happens in one transaction: if any
   * row fails, nothing is saved, so the server never holds half a game.
   *
   * Reanalysis (D-060): when a game comes with `mistakesComplete`, the mistakes it lists
   * are the game's whole current set. Any other active mistake of that game is archived
   * (archived_at set), not deleted: its reviews and attempts stay as history, it stops
   * being a puzzle, and /sync/state no longer sends it to other devices. A mistake that
   * comes back in a later analysis is made active again.
   *
   * An upload from an older analysis than the stored one changes nothing (D-273). `newer` in
   * the answer has the stored set, so that device can catch up.
   */
  app.post('/api/sync/games', { onRequest: requireUser }, async (req, reply) => {
    const body = parseBody(gamesBody, req.body, reply);
    if (!body) return;
    const userId = req.user!.id;

    return db.transaction(async (tx) => {
      const revision = await nextRevision(tx, userId);
      const has = await storedByUser(tx, userId);
      if (
        has.accounts > limits.accounts ||
        has.games >= limits.games ||
        has.mistakes >= limits.mistakes
      )
        return reply.code(413).send(FULL);
      const [account] = await tx
        .insert(chessAccounts)
        .values({ userId, platform: body.account.platform, username: body.account.username })
        .onConflictDoUpdate({
          target: [chessAccounts.userId, chessAccounts.platform, chessAccounts.username],
          // Imported again after it was removed: it is back.
          set: { lastSyncedAt: new Date(), removedAt: null },
        })
        .returning({ id: chessAccounts.id });

      const tagRows = await tx.select().from(tags);
      const tagId = new Map(tagRows.map((t) => [t.name, t.id]));
      let mistakeCount = 0;
      let archivedCount = 0;

      const stored = new Map(
        (body.games.length
          ? await tx
              .select()
              .from(games)
              .where(
                and(
                  eq(games.accountId, account!.id),
                  inArray(
                    games.platformGameId,
                    body.games.map((g) => g.platformGameId),
                  ),
                ),
              )
          : []
        ).map((g) => [g.platformGameId, g]),
      );
      const outdated: (typeof games.$inferSelect)[] = [];
      let room = body.games.some((g) => g.analysis) ? await roomForAnalyses(tx, userId, limits) : 0;

      for (const g of body.games) {
        const before = stored.get(g.platformGameId);
        // A device clock that runs ahead must not lock the others out until that time comes.
        const analyzedAt = g.analyzedAt ? new Date(Math.min(g.analyzedAt, Date.now())) : null;
        if (before?.analyzedAt && analyzedAt && analyzedAt < before.analyzedAt) {
          outdated.push(before);
          continue;
        }
        // Sent without an analysis and not as a complete set: a browser that restored its
        // puzzles and has the game again. It may only add what is missing here.
        const onlyAdd = !!before?.analyzedAt && !analyzedAt && !g.mistakesComplete;
        const fields = {
          url: g.url,
          playedAt: new Date(g.playedAt),
          timeControl: g.timeControl,
          timeClass: g.timeClass,
          color: g.color,
          result: g.result,
          opponent: g.opponent,
          openingEco: g.openingEco,
          analyzedAt: onlyAdd ? before.analyzedAt : analyzedAt,
        };
        const [game] = await tx
          .insert(games)
          .values({ accountId: account!.id, platformGameId: g.platformGameId, ...fields })
          .onConflictDoUpdate({ target: [games.accountId, games.platformGameId], set: fields })
          .returning({ id: games.id });

        const packed = g.analysis && analyzedAt ? pack(g.analysis) : null;
        if (packed && packed.length <= room) {
          const values = { analyzedAt: analyzedAt!, data: packed, revision };
          room -= packed.length;
          await tx
            .insert(gameAnalyses)
            .values({ gameId: game!.id, userId, ...values })
            .onConflictDoUpdate({
              target: gameAnalyses.gameId,
              set: values,
              // Sent again: the other devices have it already.
              setWhere: ne(gameAnalyses.analyzedAt, analyzedAt!),
            });
        } else if (before && !onlyAdd) {
          // The engine results here are from an older analysis than the mistakes below.
          await tx
            .delete(gameAnalyses)
            .where(
              and(
                eq(gameAnalyses.gameId, game!.id),
                analyzedAt ? ne(gameAnalyses.analyzedAt, analyzedAt) : undefined,
              ),
            );
        }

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
            // What the device doesn't know stays as another one sent it.
            ...(m.clockBefore !== undefined && { clockBefore: m.clockBefore }),
            ...(m.goodMoves !== undefined && { goodMoves: m.goodMoves }),
            positionKey: m.positionKey,
            structureKey: m.structureKey,
            // Null when they are missing: a line of an older analysis would explain another move.
            bestLine: m.bestLine?.join(' ') || null,
            refutationLine: m.refutationLine?.join(' ') || null,
            drawnBy: m.drawnBy ?? null,
            archivedAt: null,
            revision,
          };
          const target = [mistakes.gameId, mistakes.ply];
          const insert = tx.insert(mistakes).values({ gameId: game!.id, ply: m.ply, ...values });
          const [row] = await (
            onlyAdd
              ? insert.onConflictDoNothing({ target })
              : insert.onConflictDoUpdate({ target, set: values })
          ).returning({ id: mistakes.id });
          if (!row) continue;
          await tx.delete(mistakeTags).where(eq(mistakeTags.mistakeId, row.id));
          const tagValues = m.motifs.map((name) => ({
            mistakeId: row.id,
            tagId: tagId.get(name)!,
          }));
          if (tagValues.length) await tx.insert(mistakeTags).values(tagValues);
          mistakeCount++;
        }

        if (g.mistakesComplete) {
          const current = g.mistakes.map((m) => m.ply);
          const stale = await tx
            .update(mistakes)
            .set({ archivedAt: new Date(), revision })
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
      const current = outdated.length
        ? await selectMistakes(
            tx,
            and(
              inArray(
                mistakes.gameId,
                outdated.map((g) => g.id),
              ),
              isNull(mistakes.archivedAt),
            ),
          )
        : [];
      return {
        saved: {
          games: body.games.length - outdated.length,
          mistakes: mistakeCount,
          archived: archivedCount,
        },
        newer: outdated.map((g) => ({
          platformGameId: g.platformGameId,
          analyzedAt: g.analyzedAt!.getTime(),
          mistakes: current
            .filter((m) => m.platformGameId === g.platformGameId)
            .map(toClientMistake),
        })),
      };
    });
  });

  /**
   * Uploads puzzle review states and attempts. A puzzle the server doesn't know yet
   * (its game wasn't synced) is skipped, and its client id is listed in `skippedIds`, so
   * the client keeps it and retries after sending the game. A puzzle whose mistake is
   * archived (a newer analysis dropped it, D-060) is refused: nothing new is attached to
   * it, and its client id is listed in `rejectedIds`, so the client stops sending it. Everything else is in one
   * transaction: either all the saved items are stored, or the request fails and the
   * client keeps everything. Repeats are harmless: attempts are unique per user, puzzle
   * and time, and reviews are settled by settleReview (D-261). `reviews` in the answer
   * gives each stored review's new revision, and the server's state when it is not the one
   * that was sent.
   */
  app.post('/api/sync/progress', { onRequest: requireUser }, async (req, reply) => {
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

    const stores = await db.$count(puzzleAttempts, eq(puzzleAttempts.userId, userId));
    if (body.attempts.length && stores >= limits.attempts) return reply.code(413).send(FULL);

    const settled: { puzzleId: string; revision: number; state?: ReviewState }[] = [];
    await db.transaction(async (tx) => {
      const revision = await nextRevision(tx, userId);
      const reviewed = body.reviews.flatMap((r) => mistakeIds.get(r.puzzleId)?.id ?? []);
      const rows = reviewed.length
        ? await tx
            .select()
            .from(puzzleReviews)
            .where(
              and(eq(puzzleReviews.userId, userId), inArray(puzzleReviews.mistakeId, reviewed)),
            )
        : [];
      const stored = new Map(rows.map((r) => [r.mistakeId, r]));

      for (const r of body.reviews) {
        const mistakeId = target(r);
        if (!mistakeId) continue;
        saved(r);
        const sent = { ...r, updatedAt: r.updatedAt ?? Date.now() };
        const before = stored.get(mistakeId);
        const result = settleReview(before, sent, body.device);
        if (result === 'stored') {
          settled.push({
            puzzleId: r.puzzleId,
            revision: before!.revision,
            state: toReviewState(r.puzzleId, before!),
          });
          continue;
        }
        const state = result === 'sent' ? sent : result;
        const values = {
          dueAt: new Date(state.dueAt),
          intervalDays: state.intervalDays,
          ease: state.ease,
          successStreak: state.successStreak,
          retired: state.retired,
          updatedAt: new Date(sent.updatedAt),
          revision,
          writer: result === 'sent' ? (body.device ?? null) : null,
        };
        const [row] = await tx
          .insert(puzzleReviews)
          .values({ userId, mistakeId, ...values })
          .onConflictDoUpdate({
            target: [puzzleReviews.userId, puzzleReviews.mistakeId],
            set: values,
          })
          .returning();
        // The same puzzle can come twice in one request.
        stored.set(mistakeId, row!);
        settled.push({
          puzzleId: r.puzzleId,
          revision,
          ...(result !== 'sent' && { state: toReviewState(r.puzzleId, row!) }),
        });
      }
      for (const a of body.attempts) {
        // An attempt already stored on a puzzle that is archived now may still bring its
        // puzzle stamps (D-074): they fill the stored row's gaps. Nothing new is added.
        const archived = mistakeIds.get(a.puzzleId);
        if (archived?.archived) {
          const filled = await tx
            .update(puzzleAttempts)
            .set({ ...stampFill(a), revision })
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
            revision,
          })
          // The same attempt again (a retry, or re-sent with its puzzle stamped, D-074):
          // fill in what the stored row lacks, never change what it already has.
          .onConflictDoUpdate({
            target: [puzzleAttempts.userId, puzzleAttempts.mistakeId, puzzleAttempts.attemptedAt],
            set: { ...stampFill(a), revision },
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
      reviews: settled,
    };
  });

  /**
   * What changed on the server since the cursor, a page at a time (D-260). A new browser
   * starts without a cursor and reads until `more` is false; that is a restore. Later it
   * sends its last cursor and gets only what other devices added. The cursor holds the
   * last row of each table it has seen, so a restore that broke off goes on from there.
   *
   * Reviews and attempts come after the last mistake: a browser needs the puzzle first.
   */
  app.get('/api/sync/changes', { onRequest: requireUser }, async (req, reply) => {
    const query = parseBody(changesQuery, req.query, reply);
    if (!query) return;
    const userId = req.user!.id;
    const { limit } = query;
    const archived = query.archived === '1';
    const withAnalyses = query.analyses === '1';
    const cursor = readCursor(query.cursor, userId);

    // How much is left, for a progress bar. Asked once per restore.
    const total = query.count
      ? await countChanges(db, userId, cursor, archived, withAnalyses)
      : undefined;
    // Before the mistakes, though they go out after them. An upload that comes in between then
    // shows its mistakes first. The other way round, a device would take the new analysis,
    // and later skip the mistakes that belong to it.
    const analysisRows = withAnalyses
      ? await selectAnalyses(db, userId, cursor.analyses).limit(limit)
      : [];
    const mistakeRows = await selectMistakes(
      db,
      changedMistakes(userId, cursor.mistakes, archived),
    ).limit(limit);
    const mistakesLeft = mistakeRows.length === limit;
    const reviewRows = mistakesLeft
      ? []
      : await selectReviews(db, userId, cursor.reviews).limit(limit);
    const attemptRows = mistakesLeft
      ? []
      : await selectAttempts(db, userId, cursor.attempts).limit(limit);

    const analysesNow = mistakesLeft ? [] : analysisRows;
    const resultRows = query.results ? await changedResults(db, userId, cursor.results) : [];

    const last = (rows: { id: string; revision: number }[], before: Position): Position => {
      const row = rows.at(-1);
      return row ? [row.revision, row.id] : before;
    };
    return {
      ...(await accountState(db, userId)),
      mistakes: mistakeRows.map((m) => ({
        ...toClientMistake(m),
        ...(archived && {
          analyzedAt: m.analyzedAt?.getTime() ?? null,
          ...(m.archivedAt && { archived: true }),
        }),
      })),
      reviews: reviewRows.map((r) => ({
        ...toReviewState(puzzleIdOf(r), r),
        revision: r.revision,
      })),
      attempts: attemptRows.map(toClientAttempt),
      ...(withAnalyses && {
        analyses: analysesNow.map((a) => ({
          account: a.account,
          platformGameId: a.platformGameId,
          analyzedAt: a.analyzedAt.getTime(),
        })),
      }),
      ...(query.results && { results: byKind(resultRows) }),
      cursor: writeCursor({
        userId,
        mistakes: last(mistakeRows, cursor.mistakes),
        reviews: last(reviewRows, cursor.reviews),
        attempts: last(attemptRows, cursor.attempts),
        analyses: last(analysesNow, cursor.analyses),
        results: Math.max(cursor.results, ...resultRows.map((r) => r.revision)),
      }),
      more: mistakesLeft || [reviewRows, attemptRows, analysesNow].some((r) => r.length === limit),
      ...(total !== undefined && { total }),
      // A page can be newer than its server, right after an update. It sends its old numbers of
      // good moves only to a server that keeps them (D-614).
      goodMoves: true,
    };
  });

  /**
   * What a player reached on a device besides the attempts: drills, games won back, Lichess
   * puzzles and ratings (D-629). The device sends what is new there, and it is put together
   * with what the account has.
   */
  app.post('/api/sync/results', { onRequest: requireUser }, async (req, reply) => {
    const body = parseBody(resultsSchema, req.body, reply);
    if (!body) return;
    const userId = req.user!.id;
    await db.transaction(async (tx) =>
      saveResults(tx, userId, await nextRevision(tx, userId), body),
    );
    return reply.code(204).send();
  });

  /** The engine's results for the games a device asks for, at most 100 (D-612). */
  app.get('/api/sync/analyses', { onRequest: requireUser }, async (req, reply) => {
    const query = parseBody(analysesQuery, req.query, reply);
    if (!query) return;
    const rows = await db
      .select({
        account: chessAccounts.username,
        platformGameId: games.platformGameId,
        analyzedAt: gameAnalyses.analyzedAt,
        data: gameAnalyses.data,
      })
      .from(gameAnalyses)
      .innerJoin(games, eq(games.id, gameAnalyses.gameId))
      .innerJoin(chessAccounts, eq(chessAccounts.id, games.accountId))
      .where(
        and(eq(chessAccounts.userId, req.user!.id), inArray(games.platformGameId, query.games)),
      );
    return {
      analyses: rows.map(({ data, ...a }) => ({
        ...a,
        analyzedAt: a.analyzedAt.getTime(),
        ...unpack(data),
      })),
    };
  });

  /**
   * The changes in one answer, for pages opened before /sync/changes existed. Remove it once
   * those are gone.
   */
  app.get('/api/sync/state', { onRequest: requireUser }, async (req) => {
    const userId = req.user!.id;
    return {
      ...(await accountState(db, userId)),
      mistakes: (await selectMistakes(db, changedMistakes(userId, START))).map(toClientMistake),
      reviews: (await selectReviews(db, userId, START)).map((r) => toReviewState(puzzleIdOf(r), r)),
      attempts: (await selectAttempts(db, userId, START)).map(toClientAttempt),
    };
  });

  /**
   * Removes a Chess.com account with its games and mistakes (D-342). The player's attempts at
   * its puzzles stay, because the level and the streak are counted from them on every device.
   * An attempt needs its mistake and that needs its game, so those few rows are kept as
   * history, archived like a mistake that a newer analysis dropped (D-060). Everything else is
   * deleted. Uploading a game of the account brings it back.
   *
   * The answer lists its games: a browser that restored only the puzzles has no games, and
   * can't tell which puzzles came from this account.
   */
  app.delete('/api/sync/accounts/:username', { onRequest: requireUser }, async (req, reply) => {
    const params = parseBody(accountParams, req.params, reply);
    if (!params) return;
    const userId = req.user!.id;

    return db.transaction(async (tx) => {
      const revision = await nextRevision(tx, userId);
      const [account] = await tx
        .select({ id: chessAccounts.id })
        .from(chessAccounts)
        .where(
          and(
            eq(chessAccounts.userId, userId),
            eq(chessAccounts.platform, 'chesscom'),
            eq(chessAccounts.username, params.username),
          ),
        );
      if (!account) return { games: [] };

      const itsGame = eq(games.accountId, account.id);
      const itsGames = tx.select({ id: games.id }).from(games).where(itsGame);
      const practiced = tx
        .select({ id: puzzleAttempts.mistakeId })
        .from(puzzleAttempts)
        .where(eq(puzzleAttempts.userId, userId));
      const removed = await tx
        .select({ platformGameId: games.platformGameId, color: games.color })
        .from(games)
        .where(itsGame);

      await tx
        .delete(mistakes)
        .where(and(inArray(mistakes.gameId, itsGames), notInArray(mistakes.id, practiced)));
      await tx
        .delete(games)
        .where(
          and(
            itsGame,
            notExists(
              tx.select({ id: mistakes.id }).from(mistakes).where(eq(mistakes.gameId, games.id)),
            ),
          ),
        );
      await tx
        .update(mistakes)
        .set({ archivedAt: new Date(), revision })
        .where(and(inArray(mistakes.gameId, itsGames), isNull(mistakes.archivedAt)));
      await tx.delete(gameAnalyses).where(inArray(gameAnalyses.gameId, itsGames));
      await forgetWonBacks(
        tx,
        userId,
        removed.map((g) => `chesscom:${g.platformGameId}`),
      );
      if (await tx.$count(games, itsGame))
        await tx
          .update(chessAccounts)
          .set({ removedAt: new Date() })
          .where(eq(chessAccounts.id, account.id));
      else await tx.delete(chessAccounts).where(eq(chessAccounts.id, account.id));
      return { games: removed };
    });
  });

  /** Saves user settings. Only the daily goal so far. */
  app.put('/api/settings', { onRequest: requireUser }, async (req, reply) => {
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
 *
 * When both players of a game are synced, a puzzle belongs to the one whose move it was. The
 * other player's game can hold a copy of it from before D-272; that one is never picked.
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
      color: games.color,
      fenBefore: mistakes.fenBefore,
    })
    .from(mistakes)
    .innerJoin(games, eq(games.id, mistakes.gameId))
    .innerJoin(chessAccounts, eq(chessAccounts.id, games.accountId))
    .where(and(eq(chessAccounts.userId, userId), inArray(games.platformGameId, gameIds)));
  const own = (r: (typeof rows)[number]) => sideToMove(r.fenBefore) === r.color;
  // The mover's own mistakes come last, so they win.
  for (const r of [...rows].sort((a, b) => Number(own(a)) - Number(own(b))))
    out.set(puzzleIdOf(r), { id: r.id, archived: r.archivedAt !== null });
  return out;
}
