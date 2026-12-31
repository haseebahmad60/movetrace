import { SPOT_DEFAULTS } from '@movetrace/core';
import { release, reportError } from '../errors';
import { db } from './db';
import type { Job, JobInput, JobResult } from './heavy-jobs';
import { scopeAccount } from './scope';

/*
 * The last answers of the big sums (D-620, learn note 126). With 5,000 games Deja vu needs four
 * seconds on a laptop and eight on a phone, and an app that was closed starts from nothing. So
 * the worker keeps what it found. The next visit shows that at once, and the new answer takes
 * its place some seconds later.
 */

/**
 * The jobs whose answers are kept, each with the question a visit starts with. With filters
 * there would be too many answers. A job that is not here is quick, or keeps its own answer
 * (saved-plan.ts, repeated.ts), or its answer is too big to be read quickly (openings).
 */
const KEPT: { [J in Job]?: JobInput<J> } = {
  numbers: [],
  week: [],
  carryOver: [],
  sessions: [],
  themes: [],
  dejaVu: [{ filter: {}, minGames: SPOT_DEFAULTS.minGames }],
  openingOverview: [],
  openingMistakes: [],
};

/** Is this the question whose answer is kept? */
export const isFirstQuestion = (job: Job, input: unknown[]) =>
  JSON.stringify(input) === JSON.stringify(KEPT[job]);

const keyOf = (job: Job) => `${job}|${scopeAccount()}`;
const dayOf = (time: number) => new Date(time).toDateString();

/** Keeps an answer for the next visit, if it is one of those. */
export async function keepAnswer(job: Job, input: unknown[], result: unknown): Promise<void> {
  if (!isFirstQuestion(job, input)) return;
  await db.answers
    .put({ key: keyOf(job), release: release(), at: Date.now(), result })
    // Without it the next visit waits, as it always did.
    .catch((err: unknown) => reportError(err, 'Keeping an answer'));
}

/** What the job said last time, for the account that is shown now. */
export async function lastAnswer<J extends Job>(
  job: J,
  now = Date.now(),
): Promise<JobResult<J> | undefined> {
  const saved = await db.answers.get(keyOf(job));
  if (!saved || saved.release !== release()) return undefined;
  // The last seven days are other days tomorrow.
  if (job === 'week' && dayOf(saved.at) !== dayOf(now)) return undefined;
  return saved.result as JobResult<J>;
}
