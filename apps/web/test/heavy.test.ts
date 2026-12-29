import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HeavyJobs, type FromWorker, type HeavyWorker, type ToWorker } from '../src/data/heavy';

/** A worker that answers when the test says so. */
function fake() {
  const asked: ToWorker[] = [];
  const w: HeavyWorker = {
    onmessage: null,
    onerror: null,
    postMessage: (m) => void asked.push(m),
    terminate: vi.fn(),
  };
  const say = (data: FromWorker) => w.onmessage!({ data } as MessageEvent<FromWorker>);
  return { w, asked, say };
}

const onPage = vi.fn(async (job: string, _input: unknown[]) => `${job} on the page`);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  onPage.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('big sums in a worker (D-320)', () => {
  it('gives each question its own answer', async () => {
    const f = fake();
    const jobs = new HeavyJobs(() => f.w, onPage);
    const plan = jobs.run('plan');
    const week = jobs.run('week');
    f.say({ type: 'ready' });
    f.say({ type: 'done', id: f.asked[1]!.id, result: 'the week' });
    f.say({ type: 'done', id: f.asked[0]!.id, result: 'the plan' });
    expect(await plan).toBe('the plan');
    expect(await week).toBe('the week');
    expect(onPage).not.toHaveBeenCalled();
  });

  it('hands a job its input, in the worker and on the page (D-530)', async () => {
    const f = fake();
    const jobs = new HeavyJobs(() => f.w, onPage);
    const ask = { filter: { color: 'black' as const }, minGames: 5 };
    const lists = jobs.run('dejaVu', ask);
    expect(f.asked[0]).toMatchObject({ job: 'dejaVu', input: [ask] });
    f.w.onerror!({ message: 'boom' } as ErrorEvent);
    expect(await lists).toBe('dejaVu on the page');
    void jobs.run('week');
    expect(onPage.mock.calls).toEqual([
      ['dejaVu', [ask]],
      ['week', []],
    ]);
  });

  it('passes on a job that failed, and goes on with the next one', async () => {
    const f = fake();
    const jobs = new HeavyJobs(() => f.w, onPage);
    const plan = jobs.run('plan');
    f.say({ type: 'ready' });
    f.say({ type: 'failed', id: f.asked[0]!.id, message: 'no such table' });
    await expect(plan).rejects.toThrow('no such table');
    const week = jobs.run('week');
    f.say({ type: 'done', id: f.asked[1]!.id, result: 'the week' });
    expect(await week).toBe('the week');
  });

  it.each([
    ['crashes', (f: ReturnType<typeof fake>) => f.w.onerror!({ message: 'boom' } as ErrorEvent)],
    ['never starts', () => vi.advanceTimersByTime(10_000)],
  ])('runs on the page when the worker %s', async (_, breaks) => {
    const f = fake();
    const jobs = new HeavyJobs(() => f.w, onPage);
    const plan = jobs.run('plan');
    breaks(f);
    expect(await plan).toBe('plan on the page');
    expect(f.w.terminate).toHaveBeenCalled();
    expect(await jobs.run('week')).toBe('week on the page');
    expect(f.asked).toHaveLength(1);
  });

  it('runs on the page in a browser that refuses the worker', async () => {
    const jobs = new HeavyJobs(() => {
      throw new Error('not allowed');
    }, onPage);
    expect(await jobs.run('plan')).toBe('plan on the page');
  });

  it('frees the memory after a quiet minute, and starts again when asked', async () => {
    const workers = [fake(), fake()];
    let made = 0;
    const jobs = new HeavyJobs(() => workers[made++]!.w, onPage);
    const plan = jobs.run('plan');
    workers[0]!.say({ type: 'ready' });
    vi.advanceTimersByTime(120_000);
    // Still working on it: a long job is not a quiet one.
    expect(workers[0]!.w.terminate).not.toHaveBeenCalled();
    workers[0]!.say({ type: 'done', id: 1, result: null });
    expect(await plan).toBeNull();
    vi.advanceTimersByTime(60_000);
    expect(workers[0]!.w.terminate).toHaveBeenCalled();
    void jobs.run('week');
    expect(made).toBe(2);
  });

  it('keeps the games it has read while a page with filters is open (D-530)', async () => {
    const f = fake();
    const jobs = new HeavyJobs(() => f.w, onPage);
    const letGo = jobs.hold();
    const plan = jobs.run('plan');
    f.say({ type: 'ready' });
    f.say({ type: 'done', id: 1, result: null });
    await plan;
    vi.advanceTimersByTime(600_000);
    expect(f.w.terminate).not.toHaveBeenCalled();
    letGo();
    vi.advanceTimersByTime(59_000);
    expect(f.w.terminate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(f.w.terminate).toHaveBeenCalledOnce();
  });
});
