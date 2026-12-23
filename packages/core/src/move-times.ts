import type { GamePly } from './game';

/** The clock around one move, in seconds. Null when the game doesn't say. */
export interface MoveTime {
  /** On the mover's clock when their turn began (D-271). */
  before: number | null;
  /** Left on the mover's clock after the move. */
  left: number | null;
  /** Spent on the move. */
  spent: number | null;
}

/** "600" is 10 minutes, "180+2" adds 2 seconds a move. Daily games ("1/86400") give null. */
export function parseTimeControl(tc: string): { base: number; increment: number } | null {
  const m = /^(\d+)(?:\+(\d+(?:\.\d+)?))?$/.exec(tc);
  return m ? { base: Number(m[1]), increment: Number(m[2] ?? 0) } : null;
}

/**
 * What each player had on the clock when their turn began (D-271). That is the reading after
 * their own move before, which already has the increment in it. The first move starts from
 * the full clock. In a daily game every move gets the whole allowance ("1/86400" is a day).
 * Null when it can't be known: the reading before is missing, or so is the time control.
 */
export function clocksBefore(
  after: readonly (number | null)[],
  timeControl: string,
): (number | null)[] {
  const daily = /^1\/(\d+)$/.exec(timeControl);
  if (daily) return after.map((x) => (x === null ? null : Number(daily[1])));
  const base = parseTimeControl(timeControl)?.base ?? null;
  return after.map((x, i) => {
    // Without a reading of its own the game may have no clocks at all.
    if (i < 2) return x === null ? null : base;
    return after[i - 2] ?? null;
  });
}

/**
 * How long each move took (D-092): the player's clock after their previous move, plus the
 * increment, minus their clock after this one. The first move counts from the full clock.
 * A move next to a missing reading gets null.
 */
export function moveTimes(plies: Pick<GamePly, 'clockSeconds'>[], timeControl: string): MoveTime[] {
  const tc = parseTimeControl(timeControl);
  const clocks = clocksBefore(
    plies.map((p) => p.clockSeconds),
    timeControl,
  );
  return plies.map((p, i) => {
    const left = p.clockSeconds;
    const before = clocks[i] ?? null;
    if (!tc || left === null || before === null) return { before, left, spent: null };
    // The first move's reading may or may not include the increment; never go below 0.
    return {
      before,
      left,
      spent: Math.max(0, Math.round((before + tc.increment - left) * 10) / 10),
    };
  });
}

/** "4:31", "0:09", "1:02:05" */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
