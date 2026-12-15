/**
 * Fetching politely from a public API.
 *
 * Chess.com's rules: requests made one after another are fine; requests made in
 * parallel may get "429 Too Many Requests". So we:
 * 1. send one request at a time (a queue),
 * 2. wait a minimum gap between requests,
 * 3. on a 429 or a 5xx, wait and retry, doubling the wait each time (exponential backoff).
 */

/** The part of a fetch Response we use. Keeps tests simple to fake. */
export interface FetchResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type FetchFn = (url: string) => Promise<FetchResponseLike>;

export interface PoliteFetcherOptions {
  /** Milliseconds to wait between the start of two requests. */
  minGapMs?: number;
  /** How many times to retry a 429 or 5xx before giving up. */
  maxRetries?: number;
  /** First backoff wait in ms. Doubles each retry. */
  backoffMs?: number;
  /** Injected so tests don't touch the network or real time. */
  fetchFn?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
    this.name = 'HttpError';
  }
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class PoliteFetcher {
  private readonly minGapMs: number;
  private readonly maxRetries: number;
  private readonly backoffMs: number;
  private readonly fetchFn: FetchFn;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private lastStart = -Infinity;
  /** Each request chains onto this promise, which makes them run one at a time. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(opts: PoliteFetcherOptions = {}) {
    this.minGapMs = opts.minGapMs ?? 250;
    this.maxRetries = opts.maxRetries ?? 4;
    this.backoffMs = opts.backoffMs ?? 1000;
    this.fetchFn = opts.fetchFn ?? ((url) => fetch(url));
    this.sleep = opts.sleep ?? realSleep;
    this.now = opts.now ?? Date.now;
  }

  /** Fetches JSON. Requests wait their turn, even when called in parallel. */
  getJson<T>(url: string): Promise<T> {
    const run = this.queue.then(() => this.fetchWithRetry<T>(url));
    // Keep the chain going even if this request fails.
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async fetchWithRetry<T>(url: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const wait = this.lastStart + this.minGapMs - this.now();
      if (wait > 0) await this.sleep(wait);
      this.lastStart = this.now();

      const res = await this.fetchFn(url);
      if (res.ok) return (await res.json()) as T;

      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= this.maxRetries) throw new HttpError(res.status, url);
      await this.sleep(this.backoffMs * 2 ** attempt);
    }
  }
}
