import { useLiveQuery } from 'dexie-react-hooks';
import {
  describeChange,
  filterToParams,
  MIN_CARRY_OVER,
  RECUR_WINDOW,
  type ChangeText,
  type RepeatedSpot,
} from '@movetrace/core';
import { hrefFor } from '../nav';
import { loadCarryOver } from '../priority';
import { useReport } from '../report';
import { loadRecurring } from '../reports';

const TONE_CLASS: Record<ChangeText['tone'], string> = {
  good: 'result-win',
  bad: 'result-loss',
  neutral: '',
};

const SPOTS_SHOWN = 3;

function SpotList({ spots }: { spots: RepeatedSpot[] }) {
  return (
    <ul>
      {spots.map((s) => (
        <li key={`${s.kind}:${s.key}`}>
          A {s.kind === 'position' ? 'position' : 'pawn structure'} you went wrong in {s.earlier}{' '}
          {s.earlier === 1 ? 'time' : 'times'} before gave{' '}
          {s.recent === 1 ? 'another error' : `${s.recent} more errors`} in your recent games
          {s.practicedBefore > 0 && ` (practiced ${s.practicedBefore} times before)`}.{' '}
          <a
            href={hrefFor('mistakes', {
              game: s.example.slice(0, s.example.lastIndexOf(':')),
            })}
          >
            See the recent game
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Does practice show in later games? (D-253) Silent until a practiced mistake came back. */
export function PracticeCarryOver() {
  const c = useReport(loadCarryOver, 'Practice in later games');
  if (!c?.after.games) return null;
  const said = (x: { games: number; right: number }) =>
    `${x.right} of ${x.games} (${Math.round((x.right / x.games) * 100)}%)`;
  return (
    <div className="card" data-testid="carry-over">
      <h2>Does practice show in your games?</h2>
      <p>
        Positions where you once went wrong came up again. After you practiced them, you played it
        right {said(c.after)}.
        {c.without.games > 0 && ` Without practice in between: ${said(c.without)}.`}{' '}
        <strong>
          {c.verdict === 'better'
            ? 'Practiced positions go clearly better.'
            : c.verdict === 'worse'
              ? 'Practiced positions go clearly worse.'
              : Math.min(c.after.games, c.without.games) < MIN_CARRY_OVER
                ? `Too few games to compare yet: it takes ${MIN_CARRY_OVER} on each side.`
                : 'No clear difference yet.'}
        </strong>
      </p>
    </div>
  );
}

/**
 * "Are old weaknesses coming back?" (decision D-067). Compares your latest analyzed
 * games with the ones before. Practice is shown as a fact next to the numbers; it is
 * not claimed to be the reason for a change.
 */
export function Recurring() {
  const r = useLiveQuery(() => loadRecurring(), []);
  if (!r || (!r.motifs.length && !r.spots.length)) return null;
  const since = r.since === null ? null : new Date(r.since).toLocaleDateString();
  // Nothing before the recent window: there is nothing to compare with yet.
  if (!r.previousGames)
    return (
      <div className="card">
        <h2>Are old weaknesses coming back?</h2>
        <p className="muted small">
          This compares your last {RECUR_WINDOW} analyzed games with the {RECUR_WINDOW} before them.
          You have {r.recentGames}, so there is nothing earlier to compare with yet.
        </p>
      </div>
    );

  return (
    <div className="card">
      <h2>Are old weaknesses coming back?</h2>
      <p className="muted small">
        Your last {r.recentGames} analyzed games{since && ` (since ${since})`} against the{' '}
        {r.previousGames} before them, over all time controls. The numbers are times per{' '}
        {RECUR_WINDOW} games. Practice counts are puzzle attempts made before these games. Many
        things change between two sets of games, so a change here is not proof that practice worked
        or failed.
      </p>
      {r.motifs.length > 0 && (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Tactic missed</th>
                <th scope="col">Last {r.recentGames}</th>
                <th scope="col">{r.previousGames} before</th>
                <th scope="col">Change</th>
                <th scope="col">Practiced before</th>
              </tr>
            </thead>
            <tbody>
              {r.motifs.map((m) => {
                const t = describeChange(m.comparison, false);
                return (
                  <tr key={m.motif}>
                    <th scope="row">
                      <a href={hrefFor('mistakes', filterToParams(m.filter))}>{m.label}</a>
                    </th>
                    <td>
                      {m.comparison.recent ?? 'n/a'}{' '}
                      {r.recentGames < RECUR_WINDOW && (
                        <span className="muted small">({m.recentCount} in total)</span>
                      )}
                    </td>
                    <td>
                      {m.comparison.previous ?? 'n/a'}{' '}
                      {r.previousGames < RECUR_WINDOW && (
                        <span className="muted small">({m.previousCount} in total)</span>
                      )}
                    </td>
                    <td>
                      {t.change && <strong className={TONE_CLASS[t.tone]}>{t.change}.</strong>}{' '}
                      <span className="muted small">{t.certainty}</span>
                    </td>
                    <td>
                      {m.practicedBefore ? `${m.practicedBefore} attempts` : 'not yet'}
                      {m.recentCount > 0 && (
                        <>
                          {' · '}
                          <a href={hrefFor('puzzles', filterToParams({ motif: m.motif }))}>
                            Practice
                          </a>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {r.spots.length > 0 && (
        <>
          <h3>Same spot, same trouble</h3>
          <SpotList spots={r.spots.slice(0, SPOTS_SHOWN)} />
          {r.spots.length > SPOTS_SHOWN && (
            <details>
              <summary>{r.spots.length - SPOTS_SHOWN} more</summary>
              <SpotList spots={r.spots.slice(SPOTS_SHOWN)} />
            </details>
          )}
        </>
      )}
    </div>
  );
}
