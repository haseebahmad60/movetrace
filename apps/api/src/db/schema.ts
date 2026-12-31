import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { ResultKind, TrainingResults } from '@movetrace/core';

/**
 * The PostgreSQL schema, written in TypeScript with Drizzle.
 * `pnpm --filter @movetrace/api db:generate` turns changes here into a SQL migration
 * file in apps/api/drizzle/. Read docs/learn/09-database.md for the walkthrough.
 */

/**
 * Numbers every upload (D-260). Each row an upload writes gets its number as `revision`,
 * so a device can ask for "everything after the last number I saw". One sequence for all
 * users: a number is never used twice, so it also names one exact version of a review.
 */
export const syncRevision = pgSequence('sync_revision');

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  /** Null for accounts that only sign in with Google. */
  passwordHash: text('password_hash'),
  /** Google's stable user id ("sub"), set once the account has signed in with Google. */
  googleSub: text('google_sub').unique(),
  /** Puzzles per day for the streak (gamification, decision D-029). */
  dailyGoal: integer('daily_goal').notNull().default(5),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Logged-in sessions. `id` is the SHA-256 hash of the token in the user's cookie,
 * not the token itself, so a leaked database can't be used to log in (decision D-019).
 */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('sessions_user_id_idx').on(t.userId),
    // For the cleanup of expired sessions at each login (D-262).
    index('sessions_expires_at_idx').on(t.expiresAt),
  ],
);

/**
 * Counters for the login limits, shared by every copy of the API (D-263). `key` is a
 * keyed hash of the route and the visitor's IP address, never the address itself.
 */
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').primaryKey(),
    hits: integer('hits').notNull(),
    resetsAt: timestamp('resets_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('rate_limits_resets_at_idx').on(t.resetsAt)],
);

export const chessAccounts = pgTable(
  'chess_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    platform: text('platform', { enum: ['chesscom', 'lichess'] }).notNull(),
    username: text('username').notNull(),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    /**
     * Set when the player removed the account but attempts at its puzzles are kept (D-342).
     * It is not sent to browsers any more. Null means in use.
     */
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('chess_accounts_user_platform_username').on(t.userId, t.platform, t.username),
  ],
);

export const games = pgTable(
  'games',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => chessAccounts.id, { onDelete: 'cascade' }),
    platformGameId: text('platform_game_id').notNull(),
    url: text('url').notNull(),
    playedAt: timestamp('played_at', { withTimezone: true }).notNull(),
    timeControl: text('time_control').notNull(),
    timeClass: text('time_class').notNull(),
    color: text('color', { enum: ['white', 'black'] }).notNull(),
    result: text('result', { enum: ['win', 'loss', 'draw'] }).notNull(),
    opponent: text('opponent').notNull(),
    openingEco: text('opening_eco'),
    analyzedAt: timestamp('analyzed_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('games_account_platform_game').on(t.accountId, t.platformGameId)],
);

const bytea = customType<{ data: Buffer; driverData: Uint8Array }>({
  dataType: () => 'bytea',
  fromDriver: (bytes) => Buffer.from(bytes),
});

/**
 * What the engine said about every position of a game (D-612), so another device needs no
 * engine for it. Only a whole game is ever read, so it is one packed value and not a row per
 * position: 80 rows a game would be 400,000 for a player with 5,000 games. See analyses.ts.
 */
export const gameAnalyses = pgTable(
  'game_analyses',
  {
    gameId: uuid('game_id')
      .primaryKey()
      .references(() => games.id, { onDelete: 'cascade' }),
    /** Also reachable through the game. Here for the index below. */
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The same moment as the game's `analyzed_at`, whose mistakes these are. */
    analyzedAt: timestamp('analyzed_at', { withTimezone: true }).notNull(),
    data: bytea('data').notNull(),
    /** The upload that last wrote this row (D-260). */
    revision: integer('revision').notNull(),
  },
  (t) => [index('game_analyses_user_revision_idx').on(t.userId, t.revision, t.gameId)],
);

export const mistakes = pgTable(
  'mistakes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    gameId: uuid('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    ply: integer('ply').notNull(),
    fenBefore: text('fen_before').notNull(),
    playedMove: text('played_move').notNull(),
    playedSan: text('played_san').notNull(),
    bestMove: text('best_move').notNull(),
    winPctBefore: real('win_pct_before').notNull(),
    winPctAfter: real('win_pct_after').notNull(),
    kind: text('kind', { enum: ['blunder', 'mistake', 'missed_win'] }).notNull(),
    phase: text('phase', { enum: ['opening', 'middlegame', 'endgame'] }).notNull(),
    /** Left after the move. `clock_before` is what the turn began with (D-271). */
    clockSeconds: real('clock_seconds'),
    clockBefore: real('clock_before'),
    positionKey: text('position_key').notNull(),
    structureKey: text('structure_key').notNull(),
    /**
     * Set when a newer, complete analysis of the game no longer finds this mistake
     * (decision D-060). An archived mistake is not a puzzle any more and is not restored
     * to other devices, but its reviews and attempts stay as history. Null means active.
     */
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    /** The engine's lines, moves separated by spaces, so a new device needs no engine (D-278). */
    bestLine: text('best_line'),
    refutationLine: text('refutation_line'),
    /** The rule that made the game a draw with this move (D-274). */
    drawnBy: text('drawn_by', { enum: ['repetition', 'fifty_moves'] }),
    /** How many moves would have been right (D-550). Null: no device has counted them yet. */
    goodMoves: integer('good_moves'),
    /** The upload that last wrote this row (D-260). 0: from before revisions. */
    revision: integer('revision').notNull().default(0),
  },
  (t) => [
    uniqueIndex('mistakes_game_ply').on(t.gameId, t.ply),
    index('mistakes_position_key_idx').on(t.positionKey),
    index('mistakes_structure_key_idx').on(t.structureKey),
  ],
);

export const tags = pgTable('tags', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  category: text('category', { enum: ['motif', 'strategic'] }).notNull(),
});

export const mistakeTags = pgTable(
  'mistake_tags',
  {
    mistakeId: uuid('mistake_id')
      .notNull()
      .references(() => mistakes.id, { onDelete: 'cascade' }),
    tagId: integer('tag_id')
      .notNull()
      .references(() => tags.id),
  },
  (t) => [primaryKey({ columns: [t.mistakeId, t.tagId] })],
);

export const puzzleReviews = pgTable(
  'puzzle_reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mistakeId: uuid('mistake_id')
      .notNull()
      .references(() => mistakes.id, { onDelete: 'cascade' }),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    intervalDays: integer('interval_days').notNull(),
    ease: real('ease').notNull(),
    successStreak: integer('success_streak').notNull(),
    retired: boolean('retired').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** The upload that last wrote this row (D-260). A device sends back the one it saw. */
    revision: integer('revision').notNull().default(0),
    /**
     * The browser whose state this is, as a random id. Null when the server merged two
     * devices' states, or the row came from an older client (D-261).
     */
    writer: text('writer'),
  },
  (t) => [
    index('puzzle_reviews_user_revision_idx').on(t.userId, t.revision, t.id),
    uniqueIndex('puzzle_reviews_user_mistake').on(t.userId, t.mistakeId),
    // Deleting a mistake looks for its reviews. Without this, each one read the whole table:
    // removing 3,000 games took 2.2 s instead of 0.13 s (D-342).
    index('puzzle_reviews_mistake_idx').on(t.mistakeId),
    index('puzzle_reviews_user_due_idx').on(t.userId, t.dueAt),
  ],
);

/** Every attempt, forever. Streaks, stats and later gamification are computed from this. */
export const puzzleAttempts = pgTable(
  'puzzle_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mistakeId: uuid('mistake_id')
      .notNull()
      .references(() => mistakes.id, { onDelete: 'cascade' }),
    solved: boolean('solved').notNull(),
    secondsTaken: integer('seconds_taken').notNull(),
    attemptedAt: timestamp('attempted_at', { withTimezone: true }).notNull(),
    /** Player moves completed (D-057). Null for attempts sent by older clients. */
    moves: integer('moves'),
    /**
     * The puzzle as it was at this attempt (D-074): kind, length, whether a hint or retry
     * was used, difficulty. Null for attempts sent by older clients. XP history reads
     * these, so it doesn't change when a reanalysis archives or changes the mistake.
     */
    kind: text('kind', { enum: ['blunder', 'mistake', 'missed_win'] }),
    puzzleLength: integer('puzzle_length'),
    usedHelp: boolean('used_help'),
    puzzleRating: integer('puzzle_rating'),
    /** The upload that last wrote this row (D-260). */
    revision: integer('revision').notNull().default(0),
  },
  (t) => [
    index('puzzle_attempts_user_revision_idx').on(t.userId, t.revision, t.id),
    index('puzzle_attempts_user_time_idx').on(t.userId, t.attemptedAt),
    // As for the reviews (D-342).
    index('puzzle_attempts_mistake_idx').on(t.mistakeId),
    // The same attempt sent twice (a retried sync) must not be stored twice.
    uniqueIndex('puzzle_attempts_dedupe').on(t.userId, t.mistakeId, t.attemptedAt),
  ],
);

/**
 * What the player reached in training besides the attempts (D-629): drills, games won back,
 * Lichess puzzles, ratings. One JSON value per kind. It is always read and written as a whole,
 * and nobody asks the database for a single drill.
 */
export const trainingResults = pgTable(
  'training_results',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<ResultKind>().notNull(),
    data: jsonb('data').$type<NonNullable<TrainingResults[ResultKind]>>().notNull(),
    /** The upload that last changed this row (D-260). */
    revision: integer('revision').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind] })],
);

/**
 * What the engine says about positions that come up in several of the player's games (D-631), so
 * the next device needn't search them again. One row per upload, packed like an analysis: a
 * device reads all of them once, and later the rows after the last one it has.
 */
export const repeatedPositions = pgTable(
  'repeated_positions',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The upload that wrote this row (D-260). Every upload has its own. */
    revision: integer('revision').notNull(),
    /** How deep the engine looked. A later version of the app may ask for more. */
    depth: integer('depth').notNull(),
    /** How many positions are in `data`. */
    count: integer('count').notNull(),
    data: bytea('data').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.revision] })],
);

/**
 * A browser that gets one reminder a day (D-615). It belongs to a login: when that one ends, by
 * logging out here or from another device, the reminder goes with it.
 */
export const reminders = pgTable('reminders', {
  sessionId: text('session_id')
    .primaryKey()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  /** Where the maker of the browser takes messages for it, and the two keys to lock them. */
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  /** From this hour on, on the player's own clock. */
  hour: integer('hour').notNull(),
  timeZone: text('time_zone').notNull(),
  /** The Chess.com account that this browser shows. Null means all of them. */
  account: text('account'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  /** Reminders in a row that no practice followed. */
  unanswered: integer('unanswered').notNull().default(0),
});

/** Seeded by migrations 0001, 0004 and 0011. Must match MOTIFS in packages/core/src/motifs.ts. */
export const MOTIF_TAGS = [
  'hanging_piece',
  'free_piece',
  'fork',
  'missed_mate',
  'back_rank',
  'pin',
  'skewer',
  'discovered_attack',
  'removing_the_defender',
  'deflection',
] as const;
