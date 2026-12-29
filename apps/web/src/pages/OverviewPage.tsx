import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { reportError } from '../errors';
import { ImportNewest } from '../components/ImportNewest';
import { AnalyzeMore, NextStep } from '../components/NextStep';
import { RatingTeaser } from '../components/RatingTrend';
import { OfferOnOpen } from '../components/OfferOnOpen';
import { GamesLine, StatTiles } from '../components/StatTiles';
import { WeekCard } from '../components/WeekCard';
import { Loading } from '../components/Slow';
import { heavy } from '../heavy';
import { hrefFor } from '../nav';
import type { Plan } from '../plan';
import { useReport } from '../report';
import { savedPlan } from '../saved-plan';
import { loadHomeStart, type GameRow, type HomeStart } from '../stats';

/** The home page: what to do next on a board, the headline numbers, and your week. */
export function OverviewPage() {
  const o = useLiveQuery(() => loadHomeStart(), []);
  const [saved, setSaved] = useState<Plan | null>();
  useEffect(() => {
    savedPlan().then(setSaved, (err: unknown) => reportError(err, 'Saved training priority'));
  }, []);
  if (!o) return <Loading what="The home page" className="muted home-body" />;
  return <Home o={o} saved={saved} />;
}

/**
 * Its own component, so the big sums start only when the top of the page is there: they read
 * the same database. `saved` is the training priority of the last visit, if it still fits
 * (D-323). It shows until the one worked out now is ready.
 */
function Home({ o, saved }: { o: HomeStart; saved: Plan | null | undefined }) {
  // Asked first, because it is the quicker one, and the worker does one thing at a time.
  const numbers = useReport(heavy.numbers, 'Home page numbers');
  const fresh = useReport(heavy.plan, 'Training priority');
  const plan = fresh === undefined ? saved : fresh;

  return (
    <>
      <NextStep o={o} plan={plan} conversion={numbers?.conversion} />
      <div className="home-body">
        {o.games === 0 ? (
          <HowItWorks />
        ) : (
          <>
            <div className="title-row">
              <div>
                <h2>Your games so far</h2>
                <GamesLine games={o.games} analyzed={o.analyzed} />
              </div>
              <div className="title-actions">
                <AnalyzeMore o={o} plan={plan} />
                <ImportNewest />
              </div>
            </div>
            <OfferOnOpen />
            <StatTiles scorePct={o.scorePct} numbers={numbers} />
          </>
        )}
        <div className="home-columns">
          {numbers && (
            <div>
              {/* Needs no analysis, so it is there right after an import. */}
              {numbers.rating && <RatingTeaser report={numbers.rating} />}
              {/* The week needs every position of every game. It comes last, and moves nothing. */}
              <WeekCard />
            </div>
          )}
          {numbers && numbers.latest.length > 0 && <LatestGames rows={numbers.latest} />}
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
          <strong>Import</strong> your games from Chess.com.
        </li>
        <li>
          <strong>Analyze</strong> them with Stockfish, on your own computer. Every move gets
          checked, and each game gets an accuracy score.{' '}
          <a href="/analyze-chess-com-games">More about the analysis</a>
        </li>
        <li>
          <strong>Train</strong> on puzzles made from your own{' '}
          <a href="/blunder-mistake-missed-win">blunders, mistakes and missed wins</a>. They come
          back on a schedule until you stop getting them wrong.{' '}
          <a href="/chess-puzzles-from-your-games">How the puzzles work</a>
        </li>
      </ol>
      <p>
        <strong>Deja vu</strong> finds the mistakes you make again and again in the same position,
        and what they cost you. <a href="/repeated-chess-mistakes">See an example</a>
      </p>
      <h2>Good to know</h2>
      <p data-testid="where-data-is">
        Your games and their analysis stay in this browser. A free account keeps your puzzles and
        progress on every device, but on a new device you import and analyze the games again, or
        bring them with a backup file from Settings. The analysis runs on your own computer: a
        laptop is a lot faster than a phone.
      </p>
    </>
  );
}

const RESULT = { win: 'Won', draw: 'Drew', loss: 'Lost' } as const;

function LatestGames({ rows }: { rows: GameRow[] }) {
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
          {rows.map((r) => {
            const errors = r.blunders + r.mistakes;
            return (
              <tr key={r.game.id}>
                <td>
                  <span className={`result-${r.game.result}`}>{RESULT[r.game.result]}</span> against{' '}
                  <a href={hrefFor('review', { game: r.game.id })}>{r.game.opponent}</a>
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
