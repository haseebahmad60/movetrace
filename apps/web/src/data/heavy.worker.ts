/// <reference lib="webworker" />
import { resetDejaVuCache, setKeysWorkerFactory, type KeysWorker } from '../dejavu/dejavu';
import { forwardReports } from '../errors';
import { keepAnswer } from './answers';
import type { FromWorker, ToWorker } from './heavy';
import { runJob, type Job } from './heavy-jobs';
import { replayKeys } from './keys';
import { setScopeAccount } from './scope';

/** Runs the jobs in heavy-jobs.ts one after the other, so each finds what the last one read. */

const send = (m: FromWorker) => self.postMessage(m);

// Error reports need the page (its address, sessionStorage), so the page sends them.
forwardReports((err, where) => {
  const { name, message, stack } = err instanceof Error ? err : new Error(String(err));
  send({ type: 'report', where, name, message, stack });
});

// Games are replayed right here: this is not the page, so nothing freezes.
setKeysWorkerFactory(() => {
  const w: KeysWorker = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage: (games) =>
      setTimeout(() => w.onmessage?.({ data: replayKeys(games) } as MessageEvent), 0),
    terminate: () => {},
  };
  return w;
});

/** The jobs a page is empty without. */
const FIRST: ReadonlySet<Job> = new Set<Job>(['dejaVu', 'openingOverview', 'openings']);
const waiting: ToWorker[] = [];
let busy = false;
let generation = -1;

async function work() {
  if (busy) return;
  busy = true;
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const { id, job, input, account, generation: asked } = next;
    setScopeAccount(account);
    // Dexie tells this worker about changes too, but maybe a moment after the page asked.
    if (asked !== generation) resetDejaVuCache();
    generation = asked;
    try {
      const result = await runJob(job, input);
      send({ type: 'done', id, result });
      await keepAnswer(job, input, result);
    } catch (err) {
      send({ type: 'failed', id, message: err instanceof Error ? err.message : String(err) });
    }
  }
  busy = false;
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  // Somebody is looking at an empty page. The other sums fill in numbers later on.
  if (FIRST.has(e.data.job)) waiting.unshift(e.data);
  else waiting.push(e.data);
  void work();
};

send({ type: 'ready' });
