import type { RatingReport } from '@movetrace/core';

/** The answer to "Are you improving?", then what happened, then how sure that is (D-390). */
export interface RatingText {
  answer: string;
  /** For the color: only a change beyond the usual swing is good or bad news. */
  tone: 'good' | 'bad' | 'neutral';
  what: string;
  sure: string;
}

const games = (n: number) => `${n} ${n === 1 ? 'game' : 'games'}`;

export function ratingText(r: RatingReport): RatingText {
  const span = `in your last ${games(r.games)}`;
  const size = Math.abs(r.change);
  const what = size
    ? `Your ${r.timeClass} rating went ${r.change > 0 ? 'up' : 'down'} ${size} ${size === 1 ? 'point' : 'points'} ${span}, from ${r.from} to ${r.to}.`
    : `Your ${r.timeClass} rating is ${r.to}, the same as at the start of your last ${games(r.games)}.`;
  const swing = `Luck and good or bad days alone move a rating by up to ${r.luck} points over this many games`;
  const odds = `Luck alone gives a ${r.change > 0 ? 'rise' : 'drop'} this big about 1 time in ${Math.round(1 / r.chance)}.`;
  switch (r.verdict) {
    case 'up':
      return {
        answer: 'Yes, you are getting better.',
        tone: 'good',
        what,
        sure: `${swing}. This is more.`,
      };
    case 'probably up':
      return {
        answer: 'Probably, yes.',
        tone: 'neutral',
        what,
        sure: `${odds} More games will tell.`,
      };
    case 'level':
      return {
        answer: 'You are holding your level.',
        tone: 'neutral',
        what,
        sure: `${swing}, so this says nothing yet.`,
      };
    case 'probably down':
      return {
        answer: 'Maybe not right now.',
        tone: 'neutral',
        what,
        sure: `${odds} More games will tell.`,
      };
    case 'down':
      return { answer: 'Not right now.', tone: 'bad', what, sure: `${swing}. This is more.` };
    case 'too few games':
      return {
        answer: 'Too few games to say.',
        tone: 'neutral',
        what,
        sure: 'An answer needs at least 10 rated games in one time control.',
      };
  }
}
