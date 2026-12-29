/** This many refused requests from one address within the window, then a pause (D-541). */
export const MAX_REFUSALS = 30;
const WINDOW_MS = 10 * 60_000;
const PAUSE_MS = 15 * 60_000;

/**
 * What our own site never causes: a wrong address (404), broken data (400) or a request from
 * elsewhere (403). Not 401: that is every visitor without a login.
 */
export const isRefusal = (status: number) => status === 400 || status === 403 || status === 404;

/**
 * Notices an address that tries things out, as attack tools do for hours, and pauses it. In the
 * memory of this copy of the API: a database write for every junk request would help the attacker.
 */
export class ProbeGuard {
  private readonly seen = new Map<string, { count: number; since: number; until: number }>();

  refused(key: string, now = Date.now()) {
    let s = this.seen.get(key);
    if (!s || now - s.since > WINDOW_MS) {
      // A crowd of addresses must not fill the memory.
      if (this.seen.size >= 5000) this.seen.clear();
      s = { count: 0, since: now, until: 0 };
      this.seen.set(key, s);
    }
    if (++s.count >= MAX_REFUSALS) s.until = now + PAUSE_MS;
  }

  /** How long the address is still paused, 0 when it isn't. */
  secondsLeft(key: string, now = Date.now()): number {
    return Math.max(0, Math.ceil(((this.seen.get(key)?.until ?? 0) - now) / 1000));
  }
}
