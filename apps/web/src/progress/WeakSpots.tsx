import { filterToParams, MIN_COST, type WeaknessRow } from '@movetrace/core';
import { heavy } from '../data/heavy';
import { hrefFor } from '../ui/nav';
import { useReport } from '../data/report';
import { points } from '../dejavu/text';
import { LichessLink } from '../puzzles/LichessMore';

const VERDICT = { worse: 'You more often', better: 'You less often' } as const;

function ComparisonTable({ rows }: { rows: WeaknessRow[] }) {
  const show = (x: number, r: WeaknessRow) => `${x}${r.unit === '%' ? '%' : ''}`;
  return (
    <div className="table-scroll">
      <table className="table" data-testid="weakness-table">
        <thead>
          <tr>
            <th scope="col">What goes wrong</th>
            <th scope="col">You</th>
            <th scope="col">Opponents</th>
            <th scope="col">Difference</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">{r.label}</th>
              <td>
                {show(r.you, r)} <span className="muted small">({r.yours})</span>
              </td>
              <td>
                {show(r.them, r)} <span className="muted small">({r.theirs})</span>
              </td>
              <td>
                {r.small ? (
                  <span className="muted">Too few to judge</span>
                ) : r.verdict ? (
                  <span className={r.verdict === 'worse' ? 'result-loss' : 'result-win'}>
                    {VERDICT[r.verdict]}
                  </span>
                ) : (
                  <span className="muted">No clear gap</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The player's weak spots: what they do clearly more often than their opponents in the same
 * games (D-191, D-250), the most expensive first. One line above the list of mistakes; it
 * opens to the reasons and to every rate, also where the player is equal or better (D-476).
 */
export function WeakSpots() {
  const data = useReport(heavy.comparison, 'Weak spots');
  if (!data) return <p className="weak-box muted">Comparing you with your opponents...</p>;
  const { rows, insights } = data;
  if (!rows.length) return null;
  return (
    <details className="weak-box" data-testid="weak-spots">
      <summary>
        {insights.length ? (
          <>
            <strong>
              {insights.length === 1 ? 'Your weak spot' : `Your ${insights.length} weak spots`}:
            </strong>{' '}
            {insights.map((i) => i.label.toLowerCase()).join(', ')}
          </>
        ) : (
          <>
            <strong>You and your opponents:</strong> nothing stands out
          </>
        )}
      </summary>
      {insights.length > 0 && (
        <ol className="weak-spots">
          {insights.map((i) => (
            <li key={i.id}>
              <p>
                {i.text}{' '}
                <span className="muted small">
                  {i.extraCost >= MIN_COST
                    ? `It costs you about ${points(i.extraCost)} more than them every 20 games.`
                    : 'It costs you hardly any points.'}
                </span>
              </p>
              <span className="weak-spot-links">
                <a href={hrefFor('puzzles', filterToParams(i.filter))}>
                  {i.practiceLabel} ({i.count})
                </a>
                <LichessLink filter={i.filter}>More from Lichess</LichessLink>
              </span>
            </li>
          ))}
        </ol>
      )}
      <ComparisonTable rows={rows} />
      <p className="muted small">
        Your newest {Math.max(...rows.map((r) => r.games))} analyzed games against players within
        100 points of you, both measured by the same engine. Rates are per 100 moves, or a share
        where a % is shown, with the number of errors in brackets. A gap counts only when it is
        bigger than the usual swing between games.
      </p>
    </details>
  );
}
