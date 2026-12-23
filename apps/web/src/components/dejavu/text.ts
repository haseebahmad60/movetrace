import { isSlip, type Spot, type SpotStatus } from '@movetrace/core';

export const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** "6." or "6...", the number in front of the move played at this ply. */
export const moveNo = (ply: number) => `${Math.floor(ply / 2) + 1}${ply % 2 === 0 ? '.' : '...'}`;

export const STATUS_TEXT: Record<SpotStatus, string> = {
  unknown: 'Not analyzed',
  solid: 'Played well',
  open: 'Still going wrong',
  improving: 'Getting better',
  fixed: 'Fixed',
};

/** "1.2 points". One slip costs at least 0.1, so this never says 0. */
export function points(cost: number): string {
  const shown = cost.toFixed(1);
  return `${shown} ${shown === '1.0' ? 'point' : 'points'}`;
}

/** What the last games here say, in one sentence. */
export function statusSentence(s: Spot): string {
  switch (s.status) {
    case 'unknown':
      return 'None of these games is analyzed yet, so there is nothing to say about your moves.';
    case 'solid':
      return `You played it right in all ${plural(s.analyzed, 'analyzed game')}.`;
    case 'open': {
      const last = s.visits.findLast((v) => v.drop !== null)!;
      const before = s.visits.some((v) => v !== last && v.san === last.san && isSlip(v.drop));
      return before
        ? `Same mistake again: you played ${last.san} the last time too.`
        : `The last time you were here you went wrong with ${last.san}.`;
    }
    case 'improving':
      return s.streak === 1
        ? 'You played it right the last time. Two more like that and it counts as fixed.'
        : `You played it right the last ${s.streak} times. One more and it counts as fixed.`;
    case 'fixed':
      return `Fixed: you played it right the last ${s.streak} times.`;
  }
}
