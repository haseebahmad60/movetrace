import { isDeepStrictEqual } from 'node:util';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  DRILL_ROUNDS,
  mergeResults,
  mostResults,
  RESULT_KINDS,
  type ResultKind,
  type TrainingResults,
} from '@movetrace/core';
import type { Db } from './db/client';
import { trainingResults } from './db/schema';
import { millis } from './validate';

/*
 * Drills, games won back, Lichess puzzles and ratings in the account (D-629, learn note 128).
 */

/** A device clock that runs ahead must not beat every later result. */
const moment = millis.transform((at) => Math.min(at, Date.now()));
const count = z.number().int().min(0).max(10_000_000);

const rating = z.object({
  rating: z.number().min(-10_000).max(10_000),
  rd: z.number().positive().max(1_000),
  vol: z.number().positive().max(10),
  games: count,
  seededFrom: z.number().nullable().optional(),
  migration: z
    .object({
      method: z.enum(['replayed', 'widened']),
      from: z.object({ rating: z.number(), rd: z.number(), vol: z.number(), games: count }),
      replayed: count,
      unknown: count,
      at: millis,
    })
    .optional(),
});

const list = <T extends z.ZodType>(kind: ResultKind, key: RegExp, value: T) =>
  z
    .record(z.string().regex(key), value)
    .refine((all) => Object.keys(all).length <= mostResults(kind), 'Too many results')
    .optional();

/** What a device sends: only what is new there, by kind and key. */
export const resultsSchema = z.object({
  drills: list(
    'drills',
    /^(white|black)\|.{10,100}$/,
    z.object({
      clean: z.number().int().min(0).max(DRILL_ROUNDS),
      rounds: count,
      firstAt: moment.optional(),
      lastAt: moment,
      doneAt: moment.nullable(),
    }),
  ),
  winBacks: list(
    'winBacks',
    /^chesscom:[^:@]{1,40}$/,
    z.object({ at: z.union([z.literal(0), moment]), clean: z.boolean() }),
  ),
  lichess: list('lichess', /^[A-Za-z0-9]{3,10}$/, z.object({ at: moment, solved: z.boolean() })),
  ratings: z.object({ puzzles: rating.optional(), lichess: rating.optional() }).optional(),
});

const ofUser = (userId: string) => eq(trainingResults.userId, userId);

/**
 * Puts what a device sent together with what the account has. A kind that stays the same keeps
 * its revision, so no other device reads it again. The caller has locked the user's row.
 */
export async function saveResults(
  tx: Pick<Db, 'select' | 'insert'>,
  userId: string,
  revision: number,
  sent: TrainingResults,
) {
  const kinds = RESULT_KINDS.filter((k) => sent[k]);
  if (!kinds.length) return;
  const rows = await tx
    .select()
    .from(trainingResults)
    .where(and(ofUser(userId), inArray(trainingResults.kind, kinds)));
  const before = byKind(rows);
  const after = mergeResults(before, sent);
  for (const kind of kinds.filter((k) => !isDeepStrictEqual(before[k], after[k]))) {
    const values = { data: after[kind]!, revision };
    await tx
      .insert(trainingResults)
      .values({ userId, kind, ...values })
      .onConflictDoUpdate({ target: [trainingResults.userId, trainingResults.kind], set: values });
  }
}

type Row = typeof trainingResults.$inferSelect;
export const byKind = (rows: Row[]) =>
  Object.fromEntries(rows.map((r) => [r.kind, r.data])) as TrainingResults;

/** The kinds that changed after a revision. At most four rows, so they need no pages. */
export const changedResults = (db: Db, userId: string, after: number): Promise<Row[]> =>
  db
    .select()
    .from(trainingResults)
    .where(and(ofUser(userId), gt(trainingResults.revision, after)));

/** Takes the games of a removed Chess.com account off the list of games won back (D-342). */
export const forgetWonBacks = (tx: Pick<Db, 'update'>, userId: string, gameIds: string[]) =>
  tx
    .update(trainingResults)
    .set({ data: sql`${trainingResults.data} - ${sql.param(gameIds)}::text[]` })
    .where(and(ofUser(userId), eq(trainingResults.kind, 'winBacks')));
