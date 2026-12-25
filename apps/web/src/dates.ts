/*
 * Dates the way a player says them, in the browser's language. In one place, so every page
 * writes them the same way (D-471).
 */

const DAY = 86_400_000;
const DAY_AND_MONTH = { day: 'numeric', month: 'short' } as const;
// Made once: making one takes longer than writing a hundred dates with it.
const thisYear = new Intl.DateTimeFormat(undefined, DAY_AND_MONTH);
const otherYear = new Intl.DateTimeFormat(undefined, { ...DAY_AND_MONTH, year: 'numeric' });
const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);

/** "24 Nov" or "Nov 24", with the year when it is another one. */
export function day(at: number, now = Date.now()): string {
  const same = new Date(at).getFullYear() === new Date(now).getFullYear();
  return (same ? thisYear : otherYear).format(at);
}

/** When something comes back: "tomorrow", "in 3 days", or after two weeks "on 24 Jan". */
export function dueIn(at: number, now = Date.now()): string {
  const days = Math.round((midnight(at) - midnight(now)) / DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return days <= 14 ? `in ${days} days` : `on ${day(at, now)}`;
}

/** "3 min ago", for the last import and the last sync. */
export function timeAgo(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `on ${day(at, now)}`;
}
