import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { estimateMinutes, nextBatch } from '../components/NextStep';
import { GameFilters } from '../components/GameFilters';
import { ImportNewest } from '../components/ImportNewest';
import { GamesLine, StatTiles } from '../components/StatTiles';
import { DeepScanLink, isLongGame } from '../components/DeepScanLink';
import { day } from '../dates';
import { deepScannedGames, useDeepScan } from '../engine/deep';
import { DEFAULT_DEPTH, defaultPoolSize } from '../engine/settings';
import { ENGINE_NAME } from '../engine/engine';
import {
  engineCores,
  minutesLeft,
  startAnalysis,
  stopAnalysis,
  useAnalysisRun,
} from '../engine/run';
import { gameFilterFrom, gameFilterParams, isFiltered, matchesGame } from '../game-filter';
import { go, hrefFor, replaceParams } from '../nav';
import { gamesToRecheck, loadOverview } from '../stats';
import { useKept } from '../visits';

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

export function GamesPage({ params }: { params: URLSearchParams }) {
  const o = useLiveQuery(() => loadOverview(), []);
  const run = useAnalysisRun();
  const deep = useDeepScan();
  const filter = useMemo(() => gameFilterFrom(params), [params]);
  const recheck = useLiveQuery(gamesToRecheck, []) ?? [];
  // The number the run will really use: the Settings choice, else one per spare core.
  const engines = useLiveQuery(engineCores, []) ?? defaultPoolSize();
  const deepScanned = useLiveQuery(deepScannedGames, []);
  /** What is typed in the box, null until then. A text, so it can be empty while you type. */
  const [chosen, setChosen] = useState<string | null>(null);
  // Long lists render in pages of 300 rows, so 2,000+ games stay quick to show.
  const [shown, setShown] = useKept('rows', PAGE_ROWS);

  if (!o) return <p className="muted">Loading...</p>;

  const gameLabel = (id: string) => {
    const g = o.rows.find((r) => r.game.id === id)?.game;
    return g ? `vs ${g.opponent}, ${day(g.playedAt)}` : id;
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

  const waiting = new Set(o.pending.map((g) => g.id));
  const p = run.progress;
  const left = p ? minutesLeft(p) : null;
  const filtered = isFiltered(filter);
  const rows = o.rows.filter((r) => matchesGame(filter, r.game, !waiting.has(r.game.id)));
  const pending = o.pending.filter((g) => matchesGame(filter, g, false));
  const standard = nextBatch(o.games - o.pending.length);
  // An empty box, or zero, means the default: 10 games first, then 50.
  const limit = Math.floor(Number(chosen)) || standard;
  const batch = Math.min(limit, pending.length);

  return (
    <section>
      <div className="title-row">
        <h1>Games</h1>
        <ImportNewest />
      </div>
      <GamesLine games={o.games} analyzed={o.analyzed} />
      <StatTiles scorePct={o.scorePct} numbers={o} />

      <GameFilters
        filter={filter}
        rows={o.rows}
        onChange={(next) => {
          setShown(PAGE_ROWS);
          replaceParams('games', gameFilterParams(next));
        }}
      />

      <div className="card">
        {pending.length > 0 || run.running ? (
          <>
            <p>
              <strong>
                {pending.length} {filtered && 'of these '}
                {pending.length === 1 ? 'game is' : 'games are'} waiting for analysis.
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
                  max={pending.length || 1}
                  value={chosen ?? standard}
                  disabled={run.running}
                  onChange={(e) => setChosen(e.target.value)}
                />
              </label>
              {run.running ? (
                <button type="button" className="secondary" onClick={stopAnalysis}>
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => startAnalysis(pending.slice(0, limit))}
                  disabled={!pending.length}
                >
                  Analyze {batch} {batch === 1 ? 'game' : 'games'}
                </button>
              )}
              {!run.running && batch > 0 && (
                <span className="muted">about {estimateMinutes(batch)} min</span>
              )}
            </div>
          </>
        ) : filtered ? (
          <p>{rows.length ? 'All of these games are analyzed.' : 'No game fits these filters.'}</p>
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
        {run.running && !p?.done && deep?.status === 'running' && (
          <p role="status">Your games are next: the deep scan finishes first.</p>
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
        <table className="table games-table">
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
            {rows.slice(0, shown).map((r) => (
              <tr key={r.game.id}>
                <td>{day(r.game.playedAt)}</td>
                <td className="cap">{r.game.timeClass}</td>
                <td>
                  <a href={r.game.url} target="_blank" rel="noreferrer">
                    {r.game.opponent}
                  </a>
                </td>
                <td className={`result-${r.game.result} cap`}>{r.game.result}</td>
                <td className="small">{r.opening ?? <span className="muted">Unknown</span>}</td>
                <td className="game-moves">{r.moves}</td>
                {r.accuracy === null ? (
                  <td className="muted">Not analyzed yet</td>
                ) : (
                  <td className={`game-accuracy ${accuracyClass(r.accuracy)}`}>{r.accuracy}%</td>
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
      {rows.length > shown && (
        <p className="muted">
          Showing the newest {shown} of {rows.length} games.{' '}
          <button type="button" className="secondary" onClick={() => setShown(shown + PAGE_ROWS)}>
            Show {Math.min(PAGE_ROWS, rows.length - shown)} more
          </button>
        </p>
      )}
    </section>
  );
}
