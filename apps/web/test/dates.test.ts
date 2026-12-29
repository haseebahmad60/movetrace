import { describe, expect, it } from 'vitest';
import { day, dueIn, timeAgo } from '../src/ui/dates';

const NOW = new Date(2026, 11, 24, 22, 30).getTime();
const at = (d: number, h = 9) => new Date(2026, 11, d, h).getTime();

describe('dates', () => {
  it('leaves the year out while it is this one', () => {
    expect(day(at(3), NOW)).not.toContain('2026');
    expect(day(new Date(2025, 10, 3).getTime(), NOW)).toContain('2025');
  });

  it('counts days by the calendar, not by 24 hours', () => {
    expect(dueIn(at(24, 23), NOW)).toBe('today');
    expect(dueIn(at(20), NOW)).toBe('today');
    // Ten and a half hours from now, but on another date.
    expect(dueIn(at(25), NOW)).toBe('tomorrow');
    expect(dueIn(at(27), NOW)).toBe('in 3 days');
    expect(dueIn(new Date(2027, 0, 20).getTime(), NOW)).toMatch(/^on .*2027/);
  });

  it('says how long ago something was', () => {
    expect(timeAgo(NOW - 20_000, NOW)).toBe('just now');
    expect(timeAgo(NOW - 5 * 60_000, NOW)).toBe('5 min ago');
    expect(timeAgo(NOW - 3 * 3_600_000, NOW)).toBe('3 h ago');
    expect(timeAgo(at(3), NOW)).toBe(`on ${day(at(3), NOW)}`);
  });
});
