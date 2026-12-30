import { and, eq, getTableColumns, gt, isNull, max } from 'drizzle-orm';
import { countWaiting, onePerPosition } from '@movetrace/core';
import type { Db } from './db/client';
import {
  chessAccounts,
  games,
  mistakes,
  puzzleAttempts,
  puzzleReviews,
  reminders,
  sessions,
} from './db/schema';
import { reportError } from './errors';
import type { Message, Push } from './push';

/*
 * One reminder a day (D-615, learn note 124). A schedule calls sendReminders once an hour
 * (remind.ts). A browser gets its reminder from its chosen hour on, only when puzzles are due and
 * the player hasn't practiced that day. Nobody is nagged: after a few without an answer, it stops
 * until the player practices again.
 */

/**
 * The hours in which a reminder may go out. The first run sends most of them. The others are for
 * a run that failed, and for puzzles that become due a little later.
 */
const HOURS = 3;
/** Reminders in a row without any practice. The last one says that it is the last. */
export const MAX_UNANSWERED = 3;

export const WELCOME: Message = {
  title: 'Your daily reminder is on',
  body: 'You get one when puzzles are due and you have not practiced that day.',
};

const reminder = (due: number, last: boolean): Message => ({
  title: due === 1 ? '1 puzzle is due for review' : `${due} puzzles are due for review`,
  body: last
    ? 'This is the last reminder until you practice again.'
    : 'They come from the mistakes in your own games.',
});

/** The day and the hour on the clock of a time zone. Sweden writes "2026-12-30 18:05:00". */
function localTime(at: Date, timeZone: string) {
  const text = at.toLocaleString('sv-SE', { timeZone });
  return { day: text.slice(0, 10), hour: Number(text.slice(11, 13)) };
}

/** Sends the reminders whose time has come. Returns how many. */
export async function sendReminders(db: Db, push: Push, now = new Date()): Promise<number> {
  const rows = await db
    .select({ ...getTableColumns(reminders), userId: sessions.userId })
    .from(reminders)
    .innerJoin(sessions, eq(sessions.id, reminders.sessionId))
    .where(gt(sessions.expiresAt, now));
  let sent = 0;
  for (const row of rows) {
    try {
      if (await remind(db, push, row, now)) sent++;
    } catch (err) {
      // One browser with a problem must not cost the others their reminder.
      await reportError(err, 'Sending a reminder');
    }
  }
  return sent;
}

type Row = typeof reminders.$inferSelect & { userId: string };

async function remind(db: Db, push: Push, row: Row, now: Date): Promise<boolean> {
  const today = localTime(now, row.timeZone);
  const isToday = (at: Date | null) => !!at && localTime(at, row.timeZone).day === today.day;
  if (today.hour < row.hour || today.hour >= row.hour + HOURS || isToday(row.sentAt)) return false;

  const practiced = await lastPractice(db, row.userId);
  if (isToday(practiced)) return false;
  const answered = !row.sentAt || (!!practiced && practiced > row.sentAt);
  const unanswered = answered ? 0 : row.unanswered;
  if (unanswered >= MAX_UNANSWERED) return false;
  const due = await puzzlesDue(db, row.userId, row.account, now);
  if (!due) return false;

  const mine = eq(reminders.sessionId, row.sessionId);
  // Noted before it is sent, and only if nobody else did: Vercel may start a run twice.
  const noted = await db
    .update(reminders)
    .set({ sentAt: now, unanswered: unanswered + 1 })
    .where(and(mine, row.sentAt ? eq(reminders.sentAt, row.sentAt) : isNull(reminders.sentAt)))
    .returning({ id: reminders.sessionId });
  if (!noted.length) return false;
  try {
    const taken = await push.send(row, reminder(due, unanswered + 1 === MAX_UNANSWERED));
    if (!taken) await db.delete(reminders).where(mine);
    return taken;
  } catch (err) {
    // Not sent after all, so the next run may try again.
    await db.update(reminders).set({ sentAt: row.sentAt, unanswered: row.unanswered }).where(mine);
    throw err;
  }
}

async function lastPractice(db: Db, userId: string): Promise<Date | null> {
  const [row] = await db
    .select({ at: max(puzzleAttempts.attemptedAt) })
    .from(puzzleAttempts)
    .where(eq(puzzleAttempts.userId, userId));
  return row!.at;
}

/**
 * How many puzzles are due: the same number as on "Puzzles" in the app's menu, because the same
 * functions count them. One per position, and none where nearly every move is right.
 */
export async function puzzlesDue(
  db: Db,
  userId: string,
  account: string | null,
  now: Date,
): Promise<number> {
  const rows = await db
    .select({
      id: mistakes.id,
      positionKey: mistakes.positionKey,
      winBefore: mistakes.winPctBefore,
      winAfter: mistakes.winPctAfter,
      goodMoves: mistakes.goodMoves,
      dueAt: puzzleReviews.dueAt,
      retired: puzzleReviews.retired,
    })
    .from(puzzleReviews)
    .innerJoin(mistakes, eq(mistakes.id, puzzleReviews.mistakeId))
    .innerJoin(games, eq(games.id, mistakes.gameId))
    .innerJoin(chessAccounts, eq(chessAccounts.id, games.accountId))
    .where(
      and(
        eq(puzzleReviews.userId, userId),
        isNull(mistakes.archivedAt),
        account ? eq(chessAccounts.username, account) : undefined,
      ),
    );
  const reviews = new Map(
    rows.map((r) => [r.id, { dueAt: r.dueAt.getTime(), retired: r.retired }]),
  );
  const puzzles = onePerPosition(
    rows.map(({ id, positionKey, winBefore, winAfter, goodMoves }) => ({
      id,
      positionKey,
      drop: winBefore - winAfter,
      ...(goodMoves && { goodMoves }),
    })),
    reviews,
  );
  return countWaiting(
    puzzles.map((p) => p.id),
    reviews,
    now.getTime(),
  ).due;
}
