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

/** "went up 12 points", "went down 1 point", "did not change". */
function moved(change: number): string {
  const size = Math.abs(change);
  if (!size) return 'did not change';
  return `went ${change > 0 ? 'up' : 'down'} ${size} ${size === 1 ? 'point' : 'points'}`;
}

/** What happened in the range, and over all games: both can be true, "level" and "better". */
function whatHappened(r: RatingReport): string {
  const { timeClass, games: n, change, from, to, overall } = r;
  // A single game has nothing before it.
  if (r.points.length < 2) return `Your ${timeClass} rating is ${to}.`;
  const range = change
    ? `Your ${timeClass} rating ${moved(change)} in your last ${games(n)}, from ${from} to ${to}.`
    : `Your ${timeClass} rating is where it was ${games(n)} ago: ${to}.`;
  if (!overall) return range;
  const clear = overall.verdict === 'up' || overall.verdict === 'down';
  return `${range} Over all ${games(overall.games)} it ${moved(overall.change)}${clear ? ', which is more than luck' : ''}.`;
}

export function ratingText(r: RatingReport): RatingText {
  const what = whatHappened(r);
  const swing = `Luck alone moves a rating by up to about ${r.luck} points over ${games(r.games)}`;
  const odds = `Luck alone gives a ${r.change > 0 ? 'rise' : 'drop'} this big about 1 time in ${Math.round(1 / r.chance)}. More games will tell.`;
  switch (r.verdict) {
    case 'up':
      return {
        answer: 'Yes, you are getting better.',
        tone: 'good',
        what,
        sure: `${swing}. This is more.`,
      };
    case 'probably up':
      return { answer: 'Probably, yes.', tone: 'neutral', what, sure: odds };
    case 'level':
      return {
        answer: 'You are holding your level.',
        tone: 'neutral',
        what,
        sure: r.change ? `${swing}, so this change can be just that.` : `${swing}.`,
      };
    case 'probably down':
      return { answer: 'Maybe not right now.', tone: 'neutral', what, sure: odds };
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
