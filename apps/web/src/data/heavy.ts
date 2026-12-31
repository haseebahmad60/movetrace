import { reportError } from '../errors';
import { lastAnswer } from './answers';
import { dataGeneration } from './generation';
import type { DejaVuAsk } from '../dejavu/dejavu-lists';
import type { Job, JobInput, JobResult } from './heavy-jobs';
import { scopeAccount } from './scope';

/*
 * Runs the big sums in a Web Worker (D-320, learn note 70), so the page can be used while
 * they run. With 2,000 games they take seconds, and on the page every click waited for them.
 * If the worker can't be used, the same code runs on the page: slower, but it works.
 */

export interface ToWorker {
  id: number;
  job: Job;
  /** What the job is called with, most often nothing. */
  input: unknown[];
  account: string;
  generation: number;
}
export type FromWorker =
  | { type: 'ready' }
  | { type: 'done'; id: number; result: unknown }
  | { type: 'failed'; id: number; message: string }
  | { type: 'report'; where: string; name: string; message: string; stack?: string };

/** The part of a Worker used here, so tests can pass a fake one. */
export interface HeavyWorker {
  postMessage(message: ToWorker): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
}

/** Loading the worker's file takes well under a second. After this long, do without it. */
const READY_MS = 10_000;
/** The worker keeps every game in memory, so it stops when nobody asked for this long. */
const IDLE_MS = 60_000;

interface Waiting {
  job: Job;
  input: unknown[];
  resolve: (result: unknown) => void;
  reject: (err: Error) => void;
}

const newWorker = (): HeavyWorker =>
  new Worker(new URL('./heavy.worker.ts', import.meta.url), { type: 'module' });

export class HeavyJobs {
  private worker: HeavyWorker | null = null;
  private broken = false;
  private lastId = 0;
  private readonly waiting = new Map<number, Waiting>();
  private readyTimer: ReturnType<typeof setTimeout> | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  /** Pages that will ask again, see hold. */
  private holders = 0;

  constructor(
    private readonly create: () => HeavyWorker = newWorker,
    private readonly onPage = (job: Job, input: unknown[]): Promise<unknown> =>
      import('./heavy-jobs').then((m) => m.runJob(job, input)),
  ) {}

  run<J extends Job>(job: J, ...input: JobInput<J>): Promise<JobResult<J>> {
    return this.ask(job, input) as Promise<JobResult<J>>;
  }

  /**
   * Keeps the worker, and the games it has read, for as long as a page with filters is open.
   * Gives back the function that lets it go.
   */
  hold(): () => void {
    this.holders++;
    clearTimeout(this.idleTimer);
    return () => {
      this.holders--;
      this.rest();
    };
  }

  /** Stops the worker after a quiet while, when nobody waits for it or holds it. */
  private rest() {
    clearTimeout(this.idleTimer);
    if (!this.waiting.size && !this.holders)
      this.idleTimer = setTimeout(() => this.stop(), IDLE_MS);
  }

  private ask(job: Job, input: unknown[]): Promise<unknown> {
    if (this.broken) return this.onPage(job, input);
    clearTimeout(this.idleTimer);
    try {
      this.worker ??= this.start();
    } catch (err) {
      this.giveUp(err);
      return this.onPage(job, input);
    }
    const id = ++this.lastId;
    const worker = this.worker;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { job, input, resolve, reject });
      worker.postMessage({
        id,
        job,
        input,
        account: scopeAccount(),
        generation: dataGeneration(),
      });
    });
  }

  private start(): HeavyWorker {
    const worker = this.create();
    this.readyTimer = setTimeout(
      () => this.giveUp(new Error('The worker for the big sums did not start')),
      READY_MS,
    );
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') clearTimeout(this.readyTimer);
      else if (data.type === 'report') {
        const { name, message, stack } = data;
        reportError(Object.assign(new Error(message), { name, stack }), data.where);
      } else {
        const w = this.waiting.get(data.id);
        this.waiting.delete(data.id);
        if (data.type === 'done') w?.resolve(data.result);
        else w?.reject(new Error(data.message));
        this.rest();
      }
    };
    worker.onerror = (e) =>
      this.giveUp(new Error(`The worker for the big sums crashed: ${e.message ?? 'no reason'}`));
    return worker;
  }

  private stop() {
    clearTimeout(this.readyTimer);
    this.worker?.terminate();
    this.worker = null;
  }

  /** From now on everything runs on the page, also what was asked already. */
  private giveUp(err: unknown) {
    this.broken = true;
    this.stop();
    reportError(err, 'Big sums in the worker');
    for (const w of this.waiting.values()) this.onPage(w.job, w.input).then(w.resolve, w.reject);
    this.waiting.clear();
  }
}

const jobs = new HeavyJobs();

/** A loader that also knows what the job said last time (D-620). */
const kept = <J extends Job>(job: J, run: () => Promise<JobResult<J>>) =>
  Object.assign(run, { last: () => lastAnswer(job) });

/** The loaders for useReport. Each is one function for good, so a page doesn't load twice. */
export const heavy = {
  numbers: kept('numbers', () => jobs.run('numbers')),
  plan: () => jobs.run('plan'),
  week: kept('week', () => jobs.run('week')),
  comparison: () => jobs.run('comparison'),
  carryOver: kept('carryOver', () => jobs.run('carryOver')),
  stats: () => jobs.run('stats'),
  playChanges: () => jobs.run('playChanges'),
  repeated: () => jobs.run('repeated'),
  sessions: kept('sessions', () => jobs.run('sessions')),
  themes: kept('themes', () => jobs.run('themes')),
  dejaVu: (ask: DejaVuAsk) => jobs.run('dejaVu', ask),
  openRepeats: () => jobs.run('openRepeats'),
  openings: () => jobs.run('openings'),
  openingOverview: kept('openingOverview', () => jobs.run('openingOverview')),
  openingMistakes: kept('openingMistakes', () => jobs.run('openingMistakes')),
  slippedGames: () => jobs.run('slippedGames'),
};

export const holdWorker = () => jobs.hold();
