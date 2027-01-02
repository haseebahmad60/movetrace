import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  dailyLength,
  describeWaiting,
  filterToParams,
  MOTIF_LABEL,
  type MistakeFilter,
  recommendNext,
  sessionFilter,
  SESSIONS,
  type SessionDef,
  type SessionId,
  type SessionSummary,
} from '@movetrace/core';
import { heavy } from '../data/heavy';
import { go, hrefFor } from '../ui/nav';
import { planHref } from '../home/plan';
import { useReport } from '../data/report';
import { LichessMore } from './LichessMore';
import { planText } from '../home/plan-text';
import { loadProgress } from '../progress/progress';
import { plural } from '../dejavu/text';
import { usePref } from '../settings/prefs';

/** Opens a training session: its id and its filter go in the address. */
export function startSession(id: SessionId, focus: MistakeFilter | null) {
  go('puzzles', { session: id, ...filterToParams(sessionFilter(id, focus) ?? {}) });
}

/** The ones that are always in sight (D-573). The others are for a day with more time. */
const FIRST: readonly SessionId[] = ['daily', 'repeats', 'focus', 'dejavu'];

/** The counts as this player trains: with repeats mixed in, the daily puzzles have both. */
const countsFor = (
  { counts, daily }: Awaited<ReturnType<typeof heavy.sessions>>,
  mixed: boolean,
) => (mixed ? { ...counts, daily: daily.due + daily.fresh } : counts);

/**
 * The training sessions, each with how many puzzles it has right now. A session is a short set
 * with one purpose and a summary at the end (decision D-044). The Lichess puzzles come last:
 * your own mistakes go first (D-300).
 */
export function SessionPicker() {
  const choices = useReport(heavy.sessions, 'Training sessions');
  const today = useLiveQuery(() => loadProgress(), [])?.today;
  const mixed = usePref('repeats') === 'on';
  const counts = choices && countsFor(choices, mixed);
  const row = (s: SessionDef) => {
    const waiting = counts?.[s.id];
    const n =
      s.id === 'daily' && waiting && today ? Math.min(waiting, dailyLength(today)) : waiting;
    // The priority can also be one repeated mistake: then it opens that drill.
    const plan = s.id === 'focus' ? choices?.plan : null;
    const about =
      s.id === 'daily' && n && mixed
        ? `${describeWaiting(choices!.daily)}.`
        : plan
          ? `${planText(plan).title}.`
          : s.description;
    return (
      <li key={s.id}>
        <button
          type="button"
          className="session"
          // The counts take a moment. Until then only the priority isn't known yet.
          disabled={choices ? !n && !plan : s.id === 'focus'}
          onClick={() =>
            plan
              ? (window.location.hash = planHref(plan))
              : startSession(s.id, choices?.focus ?? null)
          }
        >
          <strong>{s.title}</strong>
          {n !== undefined && !plan && (
            <span className="small session-count">
              {n === 0 ? 'none now' : plural(n, 'puzzle')}
            </span>
          )}
          <span className="small muted">{about}</span>
        </button>
      </li>
    );
  };
  return (
    <div className="card" data-testid="sessions">
      <h2>Training sessions</h2>
      <ul className="sessions">{SESSIONS.filter((s) => FIRST.includes(s.id)).map(row)}</ul>
      <details className="fold more-sessions">
        <summary>More ways to train</summary>
        <ul className="sessions">
          {SESSIONS.filter((s) => !FIRST.includes(s.id)).map(row)}
          <li>
            <a className="session" href={hrefFor('win')}>
              <strong>Win it back</strong>
              <span className="small muted">
                Play on where you were winning and didn&apos;t win.
              </span>
            </a>
          </li>
          <li>
            <a className="session" href={hrefFor('puzzles', { lichess: 'auto' })}>
              <strong>Lichess puzzles</strong>
              <span className="small muted">
                New ones for your weak spots, when yours are done.
              </span>
            </a>
          </li>
        </ul>
      </details>
    </div>
  );
}

const minutes = (s: number) =>
  s < 60 ? plural(s, 'second') : plural(Math.round(s / 60), 'minute');

/** The end of a session: how it went, what went wrong, and what to train next. */
export function SessionEnd({
  session,
  summary,
  empty,
  filter,
  onAgain,
}: {
  session: SessionId;
  summary: SessionSummary;
  /** There was nothing to train, so nothing is "done" either. */
  empty: boolean;
  /** What the session practiced, to offer more of the same from Lichess. */
  filter: MistakeFilter;
  onAgain: () => void;
}) {
  const title = SESSIONS.find((s) => s.id === session)?.title ?? 'Session';
  const [next, setNext] = useState<ReturnType<typeof recommendNext> | undefined>(undefined);
  const [focus, setFocus] = useState<MistakeFilter | null>(null);
  /** Is there anything left for more daily puzzles? Until it is counted, there probably is. */
  const [more, setMore] = useState(true);
  // The daily puzzles end at the daily goal, so their summary says how that stands (D-623).
  const today = useLiveQuery(() => loadProgress(), [])?.today;
  const mixed = usePref('repeats') === 'on';
  const daily = session === 'daily' && !empty ? today : undefined;
  const missing = daily ? daily.goal - daily.solved : 0;

  useEffect(() => {
    let cancelled = false;
    void heavy.sessions().then((c) => {
      if (cancelled) return;
      setFocus(c.focus);
      const counts = countsFor(c, mixed);
      setNext(recommendNext(summary, session, counts));
      setMore(!!counts.daily);
    });
    return () => {
      cancelled = true;
    };
  }, [summary, session, mixed]);

  return (
    <div className="card" data-testid="session-summary">
      <h2>
        {title}: {empty ? 'nothing waiting' : 'done'}
      </h2>
      {empty ? (
        <p>There is nothing to train in this session right now.</p>
      ) : summary.attempted === 0 ? (
        <p>You didn't finish any puzzles in this session.</p>
      ) : (
        <>
          <p>
            You solved <strong>{summary.correct}</strong> of {summary.attempted}{' '}
            {summary.attempted === 1 ? 'puzzle' : 'puzzles'} ({summary.accuracy}%) in{' '}
            {minutes(summary.seconds)}.
          </p>
          {daily && (
            <p data-testid="goal-now">
              {missing > 0
                ? `${plural(missing, 'more puzzle')} solved and you meet your goal for today.`
                : `You met your goal for today: ${plural(daily.solved, 'puzzle')} solved.`}
            </p>
          )}
          {summary.missedMotifs.length > 0 && (
            <p>
              The tactics in the ones you missed:{' '}
              {summary.missedMotifs
                .map((m) => `${MOTIF_LABEL[m.motif].toLowerCase()} (${m.count})`)
                .join(', ')}
              .
            </p>
          )}
          {summary.missedPhases.length > 0 && (
            <p>
              Where they happened:{' '}
              {summary.missedPhases.map((p) => `${p.phase} (${p.count})`).join(', ')}.
            </p>
          )}
          {summary.incorrect > 0 && (
            <p className="muted small">
              The ones you missed come back tomorrow, {mixed ? 'between new puzzles' : 'in Repeats'}
              .
            </p>
          )}
        </>
      )}
      {missing > 0 && more ? (
        <button type="button" onClick={onAgain}>
          Keep going
        </button>
      ) : next === undefined ? null : next ? (
        <p>
          <strong>Next:</strong> {next.reason}{' '}
          <button
            type="button"
            onClick={() =>
              next.filter
                ? go('puzzles', { session: next.session, ...filterToParams(next.filter) })
                : startSession(next.session, focus)
            }
          >
            Start {SESSIONS.find((s) => s.id === next.session)?.title.toLowerCase()}
          </button>
        </p>
      ) : (
        <p className="muted">Nothing else waiting. Import or analyze more games for new puzzles.</p>
      )}
      <LichessMore filter={filter} />
      <button type="button" className="secondary" onClick={() => go('puzzles')}>
        Back to puzzles
      </button>
    </div>
  );
}
