import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { reportError } from '../errors';
import { FetchGames } from '../games/FetchGames';
import { ImportNewest } from '../games/ImportNewest';
import { AnalyzeMore, NextStep, WhatIsMissing } from './NextStep';
import { RatingTeaser } from '../progress/RatingTrend';
import { OfferOnOpen } from '../games/OfferOnOpen';
import { GamesLine, StatTiles } from '../progress/StatTiles';
import { WeekCard } from './WeekCard';
import { Loading } from '../ui/Slow';
import { heavy } from '../data/heavy';
import { hrefFor } from '../ui/nav';
import type { Plan } from './plan';
import { useReport } from '../data/report';
import { savedPlan } from './saved-plan';
import { loadHomeStart, type GameRow, type HomeStart } from '../progress/stats';

/** The home page: what to do next on a board, the headline numbers, and your week. */
export function OverviewPage() {
  const o = useLiveQuery(() => loadHomeStart(), []);
  const [saved, setSaved] = useState<Plan | null>();
  useEffect(() => {
    savedPlan().then(setSaved, (err: unknown) => reportError(err, 'Saved training priority'));
  }, []);
  if (!o) return <Loading what="The home page" className="muted home-body" />;
  return o.games ? <Home o={o} saved={saved} /> : <WithoutGames o={o} />;
}

/** Nothing to add up yet, so the big sums and their worker aren't loaded (D-630). */
function WithoutGames({ o }: { o: HomeStart }) {
  return (
    <>
      <NextStep o={o} plan={null} conversion={undefined} />
      <div className="home-body">
        {!o.toFetch.length ? (
          <HowItWorks />
        ) : (
          // Without a puzzle to start with, the top of the page says this already.
          o.next && (
            <div data-testid="games-elsewhere">
              <h2>Your games are not on this device yet</h2>
              <WhatIsMissing />
              <FetchGames names={o.toFetch} />
            </div>
          )
        )}
      </div>
    </>
  );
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
        Your games are kept in this browser. A free account keeps your puzzles, your progress and
        the analysis on every device. On a new device you log in and import your games again, and
        they are analyzed already. The analysis runs on your own computer: a laptop is a lot faster
        than a phone.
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
