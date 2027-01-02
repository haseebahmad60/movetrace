import {
  averageLoss,
  moveName,
  scoresAsWell,
  type Spot,
  type SpotGroup,
  type SpotStatus,
  type SpotVisit,
} from '@movetrace/core';
import { day } from '../ui/dates';

export const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** "6." or "6...", the number in front of the move played at this ply. */
export const moveNo = (ply: number) => `${Math.floor(ply / 2) + 1}${ply % 2 === 0 ? '.' : '...'}`;

export const STATUS_TEXT: Record<SpotStatus, string> = {
  unknown: 'Not checked',
  solid: 'Played well',
  open: 'Still going wrong',
  improving: 'Getting better',
  fixed: 'Fixed',
};

export const GROUP_TEXT: Record<SpotGroup, string> = {
  repeated: 'Repeated mistakes',
  once: 'Went wrong once',
  fixed: 'Fixed',
  unknown: 'Not checked yet',
  fine: 'Nothing went wrong',
};

/** What one game here says, for the dot that stands for it. */
export function visitText(v: SpotVisit): { mark: string; text: string } {
  if (v.drop === null) return { mark: '', text: 'not checked' };
  return v.slip
    ? { mark: 'visit-slip', text: 'went wrong' }
    : { mark: 'visit-right', text: 'right' };
}

/**
 * "1.2 points". One slip costs at least 0.1, so a sum of slips never says 0. A cost per 20
 * games can: check it against MIN_COST first.
 */
export function points(cost: number): string {
  const shown = cost.toFixed(1);
  return `${shown} ${shown === '1.0' ? 'point' : 'points'}`;
}

/** "−23%": the win chance the mistake loses each time, which is what the list is sorted by. */
export const eachTime = (s: Pick<Spot, 'visits'>) => `−${Math.round(averageLoss(s))}%`;

/** "12 games", or how many of them the engine has looked at when it isn't all of them. */
export const checkedGames = ({ games, analyzed }: Pick<Spot, 'games' | 'analyzed'>) =>
  `${plural(analyzed, 'game')}${analyzed < games ? ' Stockfish has checked' : ''}`;

/** "Went wrong in 3 of 5 games", with a word when it goes better lately. */
export const wentWrong = (s: Pick<Spot, 'slips' | 'games' | 'status'>) =>
  `Went wrong in ${s.slips} of ${plural(s.games, 'game')}${s.status === 'improving' ? ` · ${STATUS_TEXT.improving}` : ''}`;

/**
 * What the cost means next to the player's own results (D-534). A wrong move can score as well
 * as the better one for a long time, when opponents miss the answer. The table of moves shows
 * it, so the page says it too, with the numbers of that table.
 */
export function resultsNote(
  spot: Pick<Spot, 'habit' | 'moves'>,
  better: string | undefined,
): string | null {
  const found = scoresAsWell(spot, better);
  if (!found) return null;
  const { usual, best } = found;
  return `Your results don't show it so far: you score ${usual.scorePct}% with ${usual.san} and ${best.scorePct}% with ${best.san}.`;
}

/** What the last games here say, in one sentence. */
export function statusSentence(s: Spot): string {
  switch (s.status) {
    case 'unknown':
      return 'Stockfish has not looked at your moves here yet.';
    case 'solid':
      return `You played it right in all ${checkedGames(s)}.`;
    case 'open': {
      const last = s.visits.findLast((v) => v.drop !== null)!;
      const before = s.visits.some((v) => v !== last && moveName(v) === moveName(last) && v.slip);
      return before
        ? `You made the same mistake again on ${day(last.playedAt)}, with ${last.san}.`
        : `You last went wrong here on ${day(last.playedAt)}, with ${last.san}.`;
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
