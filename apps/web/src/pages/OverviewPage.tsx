import { useLiveQuery } from 'dexie-react-hooks';
import { TrendTeaser } from '../components/Improvement';
import { ImportNewest } from '../components/ImportNewest';
import { NextStep } from '../components/NextStep';
import { StatTiles } from '../components/StatTiles';
import { WeekCard } from '../components/WeekCard';
import { hrefFor } from '../nav';
import { useReport } from '../report';
import { loadOverview, type Overview } from '../stats';

/** The sums load after the page is up (D-276). */
const loadPlan = () => import('../priority').then((m) => m.loadPlan());

/** The home page: what to do next on a board, the headline numbers, and your week. */
export function OverviewPage() {
  const o = useLiveQuery(() => loadOverview(), []);
  const plan = useReport(loadPlan, 'Training priority');
  if (!o) return <p className="muted home-body">Loading...</p>;

  return (
    <>
      <NextStep o={o} plan={plan} />
      <div className="home-body">
        {o.games === 0 ? (
          <HowItWorks />
        ) : (
          <>
            <div className="title-row">
              <h2>Your games so far</h2>
              <ImportNewest />
            </div>
            <StatTiles o={o} />
          </>
        )}
        <div className="home-columns">
          {o.games > 0 && <WeekCard />}
          {o.analyzed > 0 && (
            <div>
              <LatestGames o={o} />
              <TrendTeaser />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function HowItWorks() {
  return (
    <>
      <h2>How Movetrace works</h2>
      <ol className="how">
        <li>
          <strong>Import</strong> your games from Chess.com. They stay in this browser.
        </li>
        <li>
          <strong>Analyze</strong> them with Stockfish, on your own computer. Every move gets
          checked, and each game gets an accuracy score.
        </li>
        <li>
          <strong>Train</strong> on puzzles made from your own blunders, mistakes and missed wins.
          They come back on a schedule until you stop getting them wrong.
        </li>
      </ol>
      <p className="muted">
        Deja vu shows the positions and pawn structures you keep reaching, and how you score in
        them.
      </p>
    </>
  );
}

const RESULT = { win: 'Won', draw: 'Drew', loss: 'Lost' } as const;

function LatestGames({ o }: { o: Overview }) {
  return (
    <div className="card">
      <h2>Latest games</h2>
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Game</th>
            <th scope="col">Accuracy</th>
            <th scope="col">Errors</th>
          </tr>
        </thead>
        <tbody>
          {o.rows
            .filter((r) => r.accuracy !== null)
            .slice(0, 5)
            .map((r) => {
              const errors = r.blunders + r.mistakes;
              return (
                <tr key={r.game.id}>
                  <td>
                    <span className={`result-${r.game.result}`}>{RESULT[r.game.result]}</span>{' '}
                    against <a href={hrefFor('review', { game: r.game.id })}>{r.game.opponent}</a>
                  </td>
                  <td>{r.accuracy}%</td>
                  <td>
                    {errors ? <a href={hrefFor('mistakes', { game: r.game.id })}>{errors}</a> : '0'}
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
    </div>
  );
}
