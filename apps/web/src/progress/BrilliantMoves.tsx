import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import type { TimeClass } from '@movetrace/core';
import { checkBrilliant, useBrilliantCheck } from '../engine/brilliant-check';
import { LabelIcon } from '../review/labels';
import { hrefFor } from '../ui/nav';
import { brilliantTotals, type BrilliantTotal } from './stats';

const sum = (t: BrilliantTotal) => t.yours + t.theirs;

/** How many brilliant moves you and your opponents played, and a way to the games (D-646). */
export function BrilliantMoves({ timeClass }: { timeClass: TimeClass }) {
  const totals = useLiveQuery(() => brilliantTotals(timeClass), [timeClass]);
  const looking = useBrilliantCheck();
  useEffect(() => void checkBrilliant(), []);
  if (!totals) return null;
  const { here, all } = totals;
  return (
    <p className="brilliant-total" data-testid="brilliant-total">
      <LabelIcon label="brilliant" />
      <span>
        <strong>
          {here.yours.toLocaleString()} brilliant {here.yours === 1 ? 'move' : 'moves'} by you
        </strong>{' '}
        and {here.theirs.toLocaleString()} by your opponents in your analyzed {timeClass} games.
        {sum(all) > sum(here) &&
          ` In all time controls: ${all.yours.toLocaleString()} and ${all.theirs.toLocaleString()}.`}{' '}
        {sum(here) > 0 && (
          <a href={hrefFor('games', { tc: timeClass, analyzed: 'brilliant' })}>Show the games</a>
        )}
        {looking && (
          <span className="muted">
            {' '}
            Still counting: {looking.done.toLocaleString()} of {looking.total.toLocaleString()}{' '}
            games.
          </span>
        )}
      </span>
    </p>
  );
}
