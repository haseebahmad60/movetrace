import type { ReactNode } from 'react';
import {
  isEmptyFilter,
  PRACTICE_LABEL,
  practiceThemeOf,
  type MistakeFilter,
} from '@movetrace/core';
import { hrefFor } from '../ui/nav';

/** A link to the Lichess puzzles that train the same thing, or nothing when no theme does. */
export function LichessLink({ filter, children }: { filter: MistakeFilter; children: ReactNode }) {
  const theme = practiceThemeOf(filter);
  if (!theme) return null;
  return <a href={hrefFor('puzzles', { lichess: theme })}>{children}</a>;
}

/**
 * Where to go on when your own puzzles are done, or too few (D-300). Below the training from
 * your own games on purpose: that comes first.
 */
export function LichessMore({ filter }: { filter: MistakeFilter }) {
  const theme = isEmptyFilter(filter) ? null : practiceThemeOf(filter);
  return (
    <p className="small" data-testid="lichess-more">
      {theme ? 'Want more?' : 'Your own mistakes come first. For more, try'}{' '}
      <a href={hrefFor('puzzles', { lichess: theme ?? 'auto' })}>
        {theme
          ? `${PRACTICE_LABEL[theme]}: new puzzles from Lichess`
          : 'Lichess puzzles for your weak spots'}
      </a>
      .
    </p>
  );
}
