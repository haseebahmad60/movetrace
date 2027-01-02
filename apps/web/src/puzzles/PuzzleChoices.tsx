import {
  describeFilter,
  filterToParams,
  isEmptyFilter,
  PUZZLE_THEMES,
  THEME_LABEL,
  type MistakeFilter,
  type PuzzleTheme,
  type SessionDef,
} from '@movetrace/core';
import { heavy } from '../data/heavy';
import { go } from '../ui/nav';
import type { PuzzleOrder } from './puzzle-queue';
import { useReport } from '../data/report';
import { setPref, usePref, type PrefValue } from '../settings/prefs';
import { SessionPicker } from './TrainingSessions';

/** Which puzzles to do, and in what order. */
export function PuzzleChoices({
  filter,
  order,
  onOrder,
}: {
  filter: MistakeFilter;
  order: PuzzleOrder;
  onOrder: (order: PuzzleOrder) => void;
}) {
  const repeats = usePref('repeats');
  const counts = useReport(heavy.themes, 'Puzzle themes');
  const pickTheme = (theme: PuzzleTheme | undefined) =>
    go('puzzles', filterToParams({ ...filter, theme }));
  return (
    <>
      <div className="puzzle-filters">
        <label>
          Theme
          <select
            data-testid="theme-picker"
            value={filter.theme ?? ''}
            onChange={(e) => pickTheme((e.target.value || undefined) as PuzzleTheme | undefined)}
          >
            <option value="">All themes</option>
            {PUZZLE_THEMES.filter((t) => counts?.get(t) || filter.theme === t).map((t) => (
              <option key={t} value={t}>
                {THEME_LABEL[t]} ({counts?.get(t) ?? 0})
              </option>
            ))}
          </select>
        </label>
        <label>
          Order
          <select value={order} onChange={(e) => onOrder(e.target.value as PuzzleOrder)}>
            <option value="newest">Newest games first</option>
            <option value="grouped">Grouped by game</option>
          </select>
        </label>
        <label>
          Repeats
          <select
            data-testid="repeats-choice"
            value={repeats}
            onChange={(e) => setPref('repeats', e.target.value as PrefValue<'repeats'>)}
          >
            <option value="off">Only new puzzles</option>
            <option value="on">Mix in puzzles I did</option>
          </select>
        </label>
      </div>
      {isEmptyFilter(filter) && <SessionPicker />}
    </>
  );
}

/** The training session on the page, and the way out of it. */
export function SessionBanner({
  session,
  filter,
  brief,
  onEnd,
}: {
  session: SessionDef;
  filter: MistakeFilter;
  /** Only the title, where there is little room. */
  brief: boolean;
  onEnd: () => void;
}) {
  return (
    <div className="puzzle-set" data-testid="session-banner">
      <p>
        <strong>{session.title}</strong>
        {session.id === 'focus' && !isEmptyFilter(filter) ? (
          <span className="muted"> Practicing {describeFilter(filter)}.</span>
        ) : (
          !brief && <span className="muted"> {session.description}</span>
        )}
      </p>
      <button type="button" className="nav-link" onClick={onEnd}>
        End session
      </button>
    </div>
  );
}

/** What is being practiced when a filter picks the puzzles, and the way back to all of them. */
export function FilterBanner({
  filter,
  puzzles,
  onClear,
}: {
  filter: MistakeFilter;
  puzzles: number;
  onClear?: () => void;
}) {
  return (
    <div className="puzzle-set">
      <p>
        Practicing {describeFilter(filter)}: {puzzles} {puzzles === 1 ? 'puzzle' : 'puzzles'}.
      </p>
      <button type="button" className="nav-link" onClick={onClear}>
        Back to all puzzles
      </button>
    </div>
  );
}
