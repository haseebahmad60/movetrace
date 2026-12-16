import { useLiveQuery } from 'dexie-react-hooks';
import { NextStep } from '../components/NextStep';
import { StatTiles } from '../components/StatTiles';
import { WeakSpots } from '../components/WeakSpots';
import { hrefFor } from '../nav';
import { loadOverview } from '../stats';

/** The home page: what to do next, the headline numbers, and your weak spots. */
export function OverviewPage() {
  const o = useLiveQuery(() => loadOverview(), []);
  if (!o) return <p className="muted">Loading...</p>;

  return (
    <section>
      <h1>Overview</h1>
      <NextStep o={o} />
      {o.games > 0 && <StatTiles o={o} />}
      <WeakSpots insights={o.insights} />
      {o.analyzed > 0 && (
        <div className="card">
          <h2>Latest games</h2>
          <ul className="list">
            {o.rows
              .filter((r) => r.accuracy !== null)
              .slice(0, 5)
              .map((r) => (
                <li key={r.game.id}>
                  <span>
                    <span className={`result-${r.game.result}`}>{r.game.result}</span> vs{' '}
                    {r.game.opponent}{' '}
                    <span className="muted">
                      · {new Date(r.game.playedAt).toLocaleDateString()}
                    </span>
                  </span>
                  <span>
                    {r.accuracy}% accuracy ·{' '}
                    <a href={hrefFor('mistakes', { game: r.game.id })}>
                      {r.blunders + r.mistakes} {r.blunders + r.mistakes === 1 ? 'error' : 'errors'}
                    </a>
                  </span>
                </li>
              ))}
          </ul>
        </div>
      )}
    </section>
  );
}
