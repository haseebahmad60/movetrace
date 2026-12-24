import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { estimateMinutes, nextBatch } from '../components/NextStep';
import { ImportNewest } from '../components/ImportNewest';
import { StatTiles } from '../components/StatTiles';
import { DeepScanLink, isLongGame } from '../components/DeepScanLink';
import { deepScannedGames } from '../engine/deep';
import { DEFAULT_DEPTH, defaultPoolSize } from '../engine/settings';
import { ENGINE_NAME } from '../engine/engine';
import {
  engineCores,
  minutesLeft,
  startAnalysis,
  stopAnalysis,
  useAnalysisRun,
} from '../engine/run';
import { go, hrefFor } from '../nav';
import { gamesToRecheck, loadOverview } from '../stats';

const PAGE_ROWS = 300;

function formatMs(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

/** Accuracy bands for color: the same cut-offs many players know from Lichess reviews. */
function accuracyClass(a: number): string {
  if (a >= 85) return 'acc-good';
  if (a >= 70) return 'acc-ok';
  return 'acc-poor';
}

export function GamesPage() {
  const o = useLiveQuery(() => loadOverview(), []);
  const run = useAnalysisRun();
  const recheck = useLiveQuery(gamesToRecheck, []) ?? [];
  // The number the run will really use: the Settings choice, else one per spare core.
  const engines = useLiveQuery(engineCores, []) ?? defaultPoolSize();
  const deepScanned = useLiveQuery(deepScannedGames, []);
  /** Null until the player changes it: then the default batch (10 first, then 50). */
  const [chosen, setChosen] = useState<number | null>(null);
  // Long lists render in pages of 300 rows, so 2,000+ games stay quick to show.
  const [shown, setShown] = useState(PAGE_ROWS);

  if (!o) return <p className="muted">Loading...</p>;

  const gameLabel = (id: string) => {
    const g = o.rows.find((r) => r.game.id === id)?.game;
    return g ? `vs ${g.opponent}, ${new Date(g.playedAt).toLocaleDateString()}` : id;
  };

  if (!o.games)
    return (
      <section>
        <h1>Games</h1>
        <div className="card">
          <p>No games yet.</p>
          <button type="button" onClick={() => go('import')}>
            Import games from Chess.com
          </button>
        </div>
      </section>
    );

  const p = run.progress;
  const left = p ? minutesLeft(p) : null;
  const limit = chosen ?? nextBatch(o.games - o.pending.length);
  const batch = Math.min(limit, o.pending.length);

  return (
    <section>
      <div className="title-row">
        <h1>Games</h1>
        <ImportNewest />
      </div>
      <StatTiles o={o} numbers={o} />

      <div className="card">
        {o.pending.length > 0 || run.running ? (
          <>
            <p>
              <strong>
                {o.pending.length} {o.pending.length === 1 ? 'game is' : 'games are'} waiting for
                analysis.
              </strong>{' '}
              <span className="muted">
                Stockfish runs in {engines} background {engines === 1 ? 'worker' : 'workers'} on
                your computer (depth {DEFAULT_DEPTH}). Keep this tab open; you can use other pages
                meanwhile.
              </span>
            </p>
            <div className="row">
              <label>
                Games to analyze (newest first)
                <input
                  type="number"
                  min={1}
                  max={o.pending.length || 1}
                  value={limit}
                  disabled={run.running}
                  onChange={(e) => setChosen(Math.max(1, Number(e.target.value)))}
                />
              </label>
              {run.running ? (
                <button type="button" className="secondary" onClick={stopAnalysis}>
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => startAnalysis(o.pending.slice(0, limit))}
                  disabled={!o.pending.length}
                >
                  Analyze {batch} {batch === 1 ? 'game' : 'games'}
                </button>
              )}
              {!run.running && batch > 0 && (
                <span className="muted">about {estimateMinutes(batch)} min</span>
              )}
            </div>
          </>
        ) : (
          <p>
            All {o.games} games are analyzed.{' '}
            <a href={hrefFor('puzzles')}>Train on your mistakes</a>.
          </p>
        )}
        {!run.running && recheck.length > 0 && (
          <div className="row">
            <span>
              {recheck.length} {recheck.length === 1 ? 'game repeats' : 'games repeat'} a position.
              MoveTrace now counts repetitions as draws, so a new analysis can change{' '}
              {recheck.length === 1 ? 'its' : 'their'} mistakes.
            </span>
            <button type="button" className="secondary" onClick={() => startAnalysis(recheck)}>
              Analyze {recheck.length === 1 ? 'it' : 'them'} again
            </button>
            <span className="muted">about {estimateMinutes(recheck.length)} min</span>
          </div>
        )}
        {p && (
          <div role="status" data-testid="analysis-progress">
            <progress value={p.done} max={p.total} />
            <p>
              {p.done} / {p.total} games · {p.mistakes} mistakes found · {formatMs(p.elapsedMs)}
              {run.running && left !== null && ` · about ${left} min left`}
              {p.failed > 0 && ` · ${p.failed} could not be analyzed`}
              {!run.running && p.done === p.total && ' · done'}
              {!run.running && p.done < p.total && ' · stopped'}
            </p>
            {p.failures.length > 0 && (
              <details className="failures">
                <summary>
                  {p.failed} {p.failed === 1 ? 'game' : 'games'} could not be analyzed. Why?
                </summary>
                <ul>
                  {p.failures.map((f) => (
                    <li key={f.gameId}>
                      {gameLabel(f.gameId)}: {f.message}
                    </li>
                  ))}
                </ul>
                <p className="muted small">
                  Finished games are saved. Failed games stay unanalyzed, so the next Analyze tries
                  them again.
                </p>
              </details>
            )}
          </div>
        )}
      </div>

      <div className="table-scroll">
        <table className="table">
          <caption className="muted small table-caption">
            <span>
              Accuracy and errors come from {ENGINE_NAME} at depth {DEFAULT_DEPTH}, run in your
              browser. A game you review is analyzed too, so it gets its accuracy here. Chess.com
              uses a different engine and formula, so its numbers will differ. Long games (rapid,
              daily, or 40 moves and more) have a deep scan here. It looks further ahead and finds
              more mistakes, takes a minute or two, and these numbers stay with the normal scan.
            </span>
          </caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Type</th>
              <th scope="col">Opponent</th>
              <th scope="col">Result</th>
              <th scope="col">Opening</th>
              <th scope="col">Moves</th>
              <th scope="col" title="How close your moves were to Stockfish's, 0 to 100">
                Your accuracy
              </th>
              <th scope="col">
                <span className="sr-only">Review and analysis</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {o.rows.slice(0, shown).map((r) => (
              <tr key={r.game.id}>
                <td>{new Date(r.game.playedAt).toLocaleDateString()}</td>
                <td className="cap">{r.game.timeClass}</td>
                <td>
                  <a href={r.game.url} target="_blank" rel="noreferrer">
                    {r.game.opponent}
                  </a>
                </td>
                <td className={`result-${r.game.result} cap`}>{r.game.result}</td>
                <td className="small">{r.opening ?? <span className="muted">Unknown</span>}</td>
                <td>{r.moves}</td>
                {r.accuracy === null ? (
                  <td className="muted">Not analyzed yet</td>
                ) : (
                  <td className={accuracyClass(r.accuracy)}>{r.accuracy}%</td>
                )}
                <td className="game-links">
                  <a
                    href={hrefFor('review', { game: r.game.id })}
                    aria-label={`Review the game against ${r.game.opponent}`}
                  >
                    Review
                  </a>
                  <a
                    href={hrefFor('analysis', { game: r.game.id })}
                    aria-label={`Analysis board for the game against ${r.game.opponent}`}
                  >
                    Analysis
                  </a>
                  {isLongGame(r) && (
                    <DeepScanLink game={r.game} ready={!!deepScanned?.has(r.game.id)} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {o.rows.length > shown && (
        <p className="muted">
          Showing the newest {shown} of {o.rows.length} games.{' '}
          <button type="button" className="secondary" onClick={() => setShown(shown + PAGE_ROWS)}>
            Show {Math.min(PAGE_ROWS, o.rows.length - shown)} more
          </button>
        </p>
      )}
    </section>
  );
}
