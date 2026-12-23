import { useLiveQuery } from 'dexie-react-hooks';
import { TrendTeaser } from '../components/Improvement';
import { ImportNewest } from '../components/ImportNewest';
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
      <div className="title-row">
        <h1>Overview</h1>
        {o.games > 0 && <ImportNewest />}
      </div>
      <NextStep o={o} />
      {o.games === 0 && (
        <div className="card">
          <h2>How Movetrace works</h2>
          <ol>
            <li>
              <strong>Import</strong> your games from Chess.com. They stay in this browser.
            </li>
            <li>
              <strong>Analyze</strong> them with Stockfish, on your own computer. Every move gets
              checked, and each game gets an accuracy score.
            </li>
            <li>
              <strong>Train</strong> on puzzles made from your own blunders, mistakes and missed
              wins. They come back on a schedule until you stop getting them wrong.
            </li>
          </ol>
          <p className="muted">
            Deja vu shows the positions and pawn structures you keep reaching, and how you score in
            them.
          </p>
        </div>
      )}
      {o.games > 0 && <StatTiles o={o} />}
      <WeakSpots insights={o.insights} mistakes={o.mistakesTotal} limit={3} />
      {o.analyzed > 0 && <TrendTeaser />}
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
