import {
  isSlip,
  moveName,
  type Spot,
  type SpotGroup,
  type SpotStatus,
  type SpotVisit,
} from '@movetrace/core';
import { day } from '../../dates';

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

export const GROUP_TEXT: Record<SpotGroup, string> = {
  repeated: 'Repeated mistakes',
  once: 'Went wrong once',
  fixed: 'Fixed',
  fine: 'Nothing went wrong',
};

/** What one game here says, for the dot that stands for it. */
export function visitText(v: SpotVisit): { mark: string; text: string } {
  if (v.drop === null) return { mark: '', text: 'not analyzed' };
  if (isSlip(v.drop)) return { mark: 'visit-slip', text: 'went wrong' };
  if (v.neutral)
    return {
      mark: 'visit-neutral',
      text: v.move
        ? 'your usual move, fine this time'
        : v.test
          ? 'another move, not checked yet if the usual one was wrong here'
          : 'another move, but the usual one was fine here too',
    };
  return { mark: 'visit-right', text: 'right' };
}

/**
 * "1.2 points". One slip costs at least 0.1, so a sum of slips never says 0. A cost per 20
 * games can: check it against MIN_COST first.
 */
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
      // The game this status comes from. In a later one the usual move may have been harmless,
      // and then "the last time" would blame the wrong game.
      const at = s.visits.findLastIndex((v) => v.drop !== null && !v.neutral);
      const last = s.visits[at]!;
      if (s.visits.slice(at + 1).some((v) => v.drop !== null))
        return `You last went wrong here on ${day(last.playedAt)}, with ${last.san}.`;
      const before = s.visits.some(
        (v) => v !== last && moveName(v) === moveName(last) && isSlip(v.drop),
      );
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

/** The opening most of these games have. They can differ: a position is reached in many ways. */
export function commonOpening(
  gameIds: readonly string[],
  openingOf: ReadonlyMap<string, string | null>,
): string | null {
  const count = new Map<string, number>();
  for (const id of gameIds) {
    const name = openingOf.get(id);
    if (name) count.set(name, (count.get(name) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
