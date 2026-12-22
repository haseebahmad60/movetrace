import type { GamePly } from './game';

/** The clock around one move, in seconds. Null when the game doesn't say. */
export interface MoveTime {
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
 * How long each move took (D-092): the player's clock after their previous move, plus the
 * increment, minus their clock after this one. The first move counts from the full clock.
 * A move next to a missing reading gets null.
 */
export function moveTimes(plies: Pick<GamePly, 'clockSeconds'>[], timeControl: string): MoveTime[] {
  const tc = parseTimeControl(timeControl);
  return plies.map((p, i) => {
    const left = p.clockSeconds;
    if (!tc || left === null) return { left, spent: null };
    const before = i < 2 ? tc.base : (plies[i - 2]!.clockSeconds ?? null);
    if (before === null) return { left, spent: null };
    // The first move's reading may or may not include the increment; never go below 0.
    return { left, spent: Math.max(0, Math.round((before + tc.increment - left) * 10) / 10) };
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
