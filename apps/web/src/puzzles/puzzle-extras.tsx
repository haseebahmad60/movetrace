import type { ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  filterToParams,
  PROVISIONAL_RD,
  THEME_LABEL,
  type Puzzle,
  type Rating,
} from '@movetrace/core';
import { canRemind } from '../account/reminder';
import { useSyncStatus } from '../account/sync';
import { usePref } from '../settings/prefs';
import { dueIn } from '../ui/dates';
import { go, hrefFor } from '../ui/nav';
import { nextReview } from './puzzle-queue';
import { NothingYet } from '../ui/NothingYet';

/* What the Puzzles page shows around the board: the rating, the gains, and the end of the queue. */

/** The daily queue is empty: every puzzle is done for now, or there are none at all yet. */
export function NothingDue({ choices }: { choices: ReactNode }) {
  const next = useLiveQuery(() => nextReview(), []);
  const { signedIn } = useSyncStatus();
  const noReminder = usePref('reminder') === 'off';
  if (!next) return null;
  if (!next.puzzles)
    return (
      <NothingYet>
        Your puzzles are made from the mistakes in your own games. Until you have some, you can
        solve <a href={hrefFor('puzzles', { lichess: 'auto' })}>puzzles from Lichess</a>.
      </NothingYet>
    );
  return (
    <>
      <div className="panel nothing-yet" data-testid="all-done">
        <p>
          <strong>{next.due ? 'You did every new puzzle.' : 'All done for now.'}</strong>{' '}
          {next.due
            ? `${next.due} you did before ${next.due === 1 ? 'is' : 'are'} due again.`
            : next.dueAt === null
              ? 'You know every puzzle, so none comes back.'
              : `The next puzzle comes back ${dueIn(next.dueAt)}.`}{' '}
          Analyze more games for new ones.
        </p>
        <p className="muted">
          A solved puzzle comes back after 1 day, then 3 days, then longer, until you solved it in 4
          reviews in a row.
        </p>
        {next.dueAt !== null && noReminder && signedIn && canRemind() && (
          <p className="muted">
            Movetrace can <a href={hrefFor('settings', { section: 'training' })}>remind you</a> when
            puzzles are due.
          </p>
        )}
        {next.due > 0 && (
          <button type="button" onClick={() => go('puzzles', { session: 'repeats' })}>
            Do the repeats
          </button>
        )}{' '}
        <button
          type="button"
          className={next.due ? 'secondary' : undefined}
          onClick={() => go('puzzles', { lichess: 'auto' })}
        >
          Practice with Lichess puzzles
        </button>
      </div>
      {choices}
    </>
  );
}

/** What this try was worth. */
export function Gains({
  xp,
  change,
  streak,
}: {
  xp: number | null;
  change: { before: Rating; after: Rating } | null;
  streak: number;
}) {
  const diff = change ? Math.round(change.after.rating) - Math.round(change.before.rating) : 0;
  return (
    <p className="gains">
      {xp !== null && (
        <span className="xp-gain" data-testid="xp-gain">
          +{xp} XP
        </span>
      )}
      {change && (
        <span data-testid="rating-change">
          Rating {Math.round(change.after.rating)}{' '}
          <span className={diff >= 0 ? 'result-win' : 'result-loss'}>
            {diff >= 0 ? `+${diff}` : `−${-diff}`}
          </span>
        </span>
      )}
      {streak > 1 && <span>{streak} in a row</span>}
    </p>
  );
}

/** "Puzzle rating 1534", with a question mark while it is still provisional (like Lichess). */
export function RatingText({ rating }: { rating: Rating }) {
  const provisional = rating.rd > PROVISIONAL_RD;
  return (
    <p
      data-testid="puzzle-rating"
      title={
        (provisional ? 'Provisional: it settles after about 15 puzzles. ' : '') +
        'Only your first try at a puzzle counts. It is measured against estimated puzzle ' +
        'difficulties on the scale of your game rating, so it is not comparable with ' +
        'Lichess or Chess.com puzzle ratings.'
      }
    >
      Puzzle rating <strong>{Math.round(rating.rating)}</strong>
      {provisional ? '?' : ''}
    </p>
  );
}

/** After a puzzle: how hard it was, and its themes. */
export function PuzzleFacts({ puzzle, rated }: { puzzle: Puzzle; rated: boolean }) {
  return (
    <div className="puzzle-facts small" data-testid="puzzle-facts">
      <p>More like this:</p>
      <ul>
        {puzzle.themes.map((t) => (
          <li key={t}>
            <a href={hrefFor('puzzles', filterToParams({ theme: t }))}>{THEME_LABEL[t]}</a>
          </li>
        ))}
      </ul>
      <p className="muted">
        <span title="Estimated from your rating in that game and the puzzle's length and themes, not from other players' attempts.">
          Estimated difficulty {puzzle.rating}.
        </span>{' '}
        {!rated && 'Not rated: you have tried this one before.'}
      </p>
    </div>
  );
}
