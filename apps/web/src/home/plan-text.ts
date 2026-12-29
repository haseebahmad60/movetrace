import { FOCUS_LENGTH, MIN_TREND_GAMES } from '@movetrace/core';
import { day } from '../ui/dates';
import { isWeakness, planHref, type Plan, type WeaknessPlan } from './plan';
import { checkedGames, plural, points, statusSentence } from '../dejavu/text';

/** Whether the weakness is getting better, with both numbers. Practice is a fact, not a cause. */
function trendText({ trend, since, tries, priority }: WeaknessPlan): string {
  const { before, after, verdict, timeClass } = trend;
  const kind = timeClass ? `${timeClass} ` : '';
  const unit = priority.insight.unit === '%' ? '%' : '';
  const per = priority.insight.unit === '%' ? '' : ' per 100 moves';
  if (since !== null && (after?.games ?? 0) < MIN_TREND_GAMES)
    return `You practiced it ${plural(tries, 'time')} since ${day(since)} and played ${plural(after?.games ?? 0, `analyzed ${kind}game`)} after that. From ${MIN_TREND_GAMES} games on, this says whether it helps.`;
  if (!before || !after || Math.min(before.games, after.games) < MIN_TREND_GAMES) return '';
  const numbers = `${after.rate}${unit}${per}, before that ${before.rate}${unit}`;
  const change =
    verdict === 'better'
      ? 'Clearly better.'
      : verdict === 'worse'
        ? 'Clearly worse.'
        : 'No clear change yet.';
  return since !== null
    ? `Since you started to practice it on ${day(since)}, in ${kind}games: ${numbers}. ${change}`
    : `In the newer half of your ${kind}games: ${numbers}. ${change}`;
}

export function planText(p: Plan) {
  if (isWeakness(p)) {
    const { insight } = p.priority;
    return {
      title: insight.title,
      later: insight.title,
      evidence: insight.text,
      basis: `Measured in ${insight.games} games against players near your rating. The gap costs you about ${points(insight.extraCost)} every 20 games.`,
      trend: trendText(p),
      action: `Practice ${Math.min(FOCUS_LENGTH, insight.count)} of these`,
    };
  }
  const { spot, slips, cost, games } = p.priority;
  const same = spot.positions.length > 1 ? 'nearly the same position' : 'this position';
  return {
    title: spot.habit ? `Stop playing ${spot.habit.san} here` : 'Fix this position',
    /** For a link, where the position is not on the board beside it. */
    later: spot.habit
      ? `a position where you keep playing ${spot.habit.san}`
      : 'a position you keep getting wrong',
    evidence: `You went wrong ${slips} times in ${same}. ${statusSentence(spot)}`,
    basis: `You reached it in ${checkedGames(spot)}. Counting the newest ${plural(games, 'game')} Stockfish has checked, it costs you about ${points(cost)} every 20 games.`,
    trend: 'It counts as fixed after three right moves in a row in real games.',
    action: 'Drill it',
  };
}

/** The board beside the advice: where the exercise starts. */
export function planPosition(p: Plan): {
  fen: string;
  color: 'white' | 'black';
  label: string;
  href: string;
} {
  const fen = isWeakness(p) ? p.first.fenBefore : p.priority.spot.exampleFen;
  const color = fen.split(' ')[1] === 'b' ? 'black' : 'white';
  return {
    fen,
    color,
    label: `Start with this position. ${color === 'black' ? 'Black' : 'White'} to move.`,
    href: planHref(p),
  };
}
