import { useEffect, useState } from 'react';
import {
  describeWaiting,
  filterToParams,
  MOTIF_LABEL,
  type MistakeFilter,
  recommendNext,
  sessionFilter,
  SESSIONS,
  type SessionId,
  type SessionSummary,
} from '@movetrace/core';
import { go } from '../nav';
import { isWeakness, planHref } from '../plan';
import { loadPlan } from '../priority';
import { useReport } from '../report';
import { sessionChoices } from '../puzzles';
import { LichessMore } from './LichessMore';
import { planText } from './plan-text';

/** Opens a training session: its id and its filter go in the address. */
export function startSession(id: SessionId, focus: MistakeFilter | null) {
  go('puzzles', { session: id, ...filterToParams(sessionFilter(id, focus) ?? {}) });
}

/** The counts of every session, and the training priority behind the first two. */
async function loadChoices() {
  const plan = await loadPlan();
  const focus = plan && isWeakness(plan) ? plan.priority.insight.filter : null;
  return { plan, focus, ...(await sessionChoices(focus)) };
}

/**
 * The six training sessions, each with how many puzzles it has right now. A session is a
 * short set with one purpose and a summary at the end (decision D-044).
 */
export function SessionPicker() {
  const choices = useReport(loadChoices, 'Training sessions');
  return (
    <div className="card" data-testid="sessions">
      <h2>Training sessions</h2>
      {/* Above the list: on a laptop its end is out of sight. */}
      <LichessMore filter={{}} />
      {/* The cards show straight away and only their counts fill in, so nothing below
          moves while the counts load. */}
      <ul className="sessions">
        {SESSIONS.map((s) => {
          const n = choices?.counts[s.id];
          // The priority can also be one repeated mistake: then it opens that drill.
          const plan = s.id === 'focus' ? choices?.plan : null;
          const count =
            n === undefined
              ? 'Counting...'
              : n === 0 && !plan
                ? 'Nothing to train yet'
                : s.id === 'daily'
                  ? describeWaiting(choices!.daily)
                  : plan
                    ? planText(plan).title
                    : `${n} ${n === 1 ? 'puzzle' : 'puzzles'}`;
          return (
            <li key={s.id}>
              <button
                type="button"
                className="session"
                disabled={!n && !plan}
                onClick={() =>
                  plan
                    ? (window.location.hash = planHref(plan))
                    : startSession(s.id, choices?.focus ?? null)
                }
              >
                <strong>{s.title}</strong>
                <span className="small muted">{s.description}</span>
                <span className="small">{count}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const minutes = (s: number) =>
  s < 60 ? `${s} seconds` : `${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? '' : 's'}`;

/** The end of a session: how it went, what went wrong, and what to train next. */
export function SessionEnd({
  session,
  summary,
  filter,
}: {
  session: SessionId;
  summary: SessionSummary;
  /** What the session practiced, to offer more of the same from Lichess. */
  filter: MistakeFilter;
}) {
  const title = SESSIONS.find((s) => s.id === session)?.title ?? 'Session';
  const [next, setNext] = useState<ReturnType<typeof recommendNext> | undefined>(undefined);
  const [focus, setFocus] = useState<MistakeFilter | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadChoices().then((c) => {
      if (cancelled) return;
      setFocus(c.focus);
      setNext(recommendNext(summary, session, c.counts));
    });
    return () => {
      cancelled = true;
    };
  }, [summary, session]);

  return (
    <div className="card" data-testid="session-summary">
      <h2>{title}: done</h2>
      {summary.attempted === 0 ? (
        <p>You didn't finish any puzzles in this session.</p>
      ) : (
        <>
          <p>
            You solved <strong>{summary.correct}</strong> of {summary.attempted}{' '}
            {summary.attempted === 1 ? 'puzzle' : 'puzzles'} ({summary.accuracy}%) in{' '}
            {minutes(summary.seconds)}.
          </p>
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
          <p className="muted small">
            The ones you missed come back tomorrow, between new puzzles.
          </p>
        </>
      )}
      {next === undefined ? null : next ? (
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
