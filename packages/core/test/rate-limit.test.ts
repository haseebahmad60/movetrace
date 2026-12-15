import { describe, expect, it } from 'vitest';
import { HttpError, PoliteFetcher, type FetchFn } from '../src/rate-limit';

/** A fake clock: sleep() just moves time forward, so tests run instantly. */
function fakeTime() {
  let t = 0;
  const sleeps: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
    sleeps,
  };
}

function respond(status: number, body: unknown = {}) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

describe('PoliteFetcher', () => {
  it('returns parsed JSON', async () => {
    const time = fakeTime();
    const f = new PoliteFetcher({ ...time, fetchFn: async () => respond(200, { a: 1 }) });
    expect(await f.getJson('u')).toEqual({ a: 1 });
  });

  it('runs requests one at a time, even when called in parallel', async () => {
    const time = fakeTime();
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchFn: FetchFn = async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      inFlight--;
      return respond(200);
    };
    const f = new PoliteFetcher({ ...time, fetchFn, minGapMs: 100 });
    await Promise.all([f.getJson('a'), f.getJson('b'), f.getJson('c')]);
    expect(maxInFlight).toBe(1);
  });

  it('waits the minimum gap between requests', async () => {
    const time = fakeTime();
    const starts: number[] = [];
    const fetchFn: FetchFn = async () => {
      starts.push(time.now());
      return respond(200);
    };
    const f = new PoliteFetcher({ ...time, fetchFn, minGapMs: 300 });
    await f.getJson('a');
    await f.getJson('b');
    await f.getJson('c');
    expect(starts).toEqual([0, 300, 600]);
  });

  it('retries a 429 with doubling waits, then succeeds', async () => {
    const time = fakeTime();
    const statuses = [429, 429, 200];
    const f = new PoliteFetcher({
      ...time,
      minGapMs: 0,
      backoffMs: 1000,
      fetchFn: async () => respond(statuses.shift()!, { ok: true }),
    });
    expect(await f.getJson('u')).toEqual({ ok: true });
    expect(time.sleeps).toEqual([1000, 2000]);
  });

  it('gives up after maxRetries', async () => {
    const time = fakeTime();
    const f = new PoliteFetcher({
      ...time,
      maxRetries: 2,
      fetchFn: async () => respond(503),
    });
    await expect(f.getJson('u')).rejects.toBeInstanceOf(HttpError);
  });

  it('does not retry a 404, and later requests still run', async () => {
    const time = fakeTime();
    let calls = 0;
    const f = new PoliteFetcher({
      ...time,
      fetchFn: async (url) => {
        calls++;
        return url === 'missing' ? respond(404) : respond(200, 'fine');
      },
    });
    await expect(f.getJson('missing')).rejects.toMatchObject({ status: 404 });
    expect(await f.getJson('ok')).toBe('fine');
    expect(calls).toBe(2);
  });
});
