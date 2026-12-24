import { describe, expect, it } from 'vitest';
import { isLoadError, RELOAD_GAP_MS, shouldReload } from '../src/update';

describe('reloading by itself after an update (D-195)', () => {
  const ok = { now: 1_000_000, last: null, online: true, busy: false };

  it('reloads once, and not again right after', () => {
    expect(shouldReload(ok)).toBe(true);
    expect(shouldReload({ ...ok, last: ok.now - 5_000 })).toBe(false);
    expect(shouldReload({ ...ok, last: ok.now - RELOAD_GAP_MS - 1 })).toBe(true);
  });

  it('never reloads while offline or while something runs that a reload would stop', () => {
    expect(shouldReload({ ...ok, online: false })).toBe(false);
    expect(shouldReload({ ...ok, busy: true })).toBe(false);
  });

  it('knows a loading error from a bug in the page', () => {
    for (const m of [
      'Failed to fetch dynamically imported module: https://x/assets/a.js',
      'error loading dynamically imported module: https://x/assets/a.js',
      'Importing a module script failed.',
    ])
      expect(isLoadError(new Error(m))).toBe(true);
    expect(isLoadError(new Error('x is not a function'))).toBe(false);
  });
});
