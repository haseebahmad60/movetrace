import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { AnalyzeBar } from '../components/AnalyzeBar';
import { GameFilters } from '../components/GameFilters';
import { ImportNewest } from '../components/ImportNewest';
import { GamesLine } from '../components/StatTiles';
import { ScoreBar } from '../components/ScoreBar';
import { DeepScanLink, isLongGame } from '../components/DeepScanLink';
import { NothingYet } from '../components/NothingYet';
import { Loading } from '../components/Slow';
import { day } from '../dates';
import { deepScannedGames } from '../engine/deep';
import { DEFAULT_DEPTH } from '../engine/settings';
import { ENGINE_NAME } from '../engine/engine';
import { gameFilterFrom, gameFilterParams, isFiltered, matchesGame } from '../game-filter';
import { go, hrefFor, replaceParams, rowClick } from '../nav';
import { averageAccuracy, gamesToRecheck, loadOverview, type GameRow } from '../stats';
import { useKept } from '../visits';

const PAGE_ROWS = 300;

/** Accuracy bands for color: the same cut-offs many players know from Lichess reviews. */
function accuracyClass(a: number): string {
  if (a >= 85) return 'acc-good';
  if (a >= 70) return 'acc-ok';
  return 'acc-poor';
}

export function GamesPage({ params }: { params: URLSearchParams }) {
  const o = useLiveQuery(() => loadOverview(), []);
  const filter = useMemo(() => gameFilterFrom(params), [params]);
  const recheck = useLiveQuery(gamesToRecheck, []) ?? [];
  const deepScanned = useLiveQuery(deepScannedGames, []);
  // Long lists render in pages of 300 rows, so 2,000+ games stay quick to show.
  const [shown, setShown] = useKept('rows', PAGE_ROWS);

  if (!o) return <Loading what="The Games page" title="Games" />;

  if (!o.games)
    return (
      <section>
        <h1>Games</h1>
        <NothingYet>Your games will be listed here, with how well you played in each.</NothingYet>
      </section>
    );

  const waiting = new Set(o.pending.map((g) => g.id));
  const filtered = isFiltered(filter);
  const rows = o.rows.filter((r) => matchesGame(filter, r.game, !waiting.has(r.game.id)));
  const pending = o.pending.filter((g) => matchesGame(filter, g, false));

  return (
    <section>
      <div className="title-row">
        <h1>Games</h1>
        <ImportNewest />
      </div>
      <GamesLine games={o.games} analyzed={o.analyzed} />

      <AnalyzeBar
        pending={pending}
        analyzed={o.games - o.pending.length}
        filtered={filtered}
        recheck={recheck}
      />

      <GameFilters
        filter={filter}
        rows={o.rows}
        onChange={(next) => {
          setShown(PAGE_ROWS);
          replaceParams('games', gameFilterParams(next));
        }}
      />
      <GamesFacts rows={rows} filtered={filtered} />

      <div className="table-scroll">
        <table className="table games-table">
          <caption className="muted small table-caption">
            <span>
              Accuracy comes from {ENGINE_NAME} at depth {DEFAULT_DEPTH}, in your browser. Chess.com
              uses another engine and formula, so its numbers differ. A deep scan looks further
              ahead and finds more mistakes, in a minute or two. It doesn&apos;t change the numbers
              here.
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
              <tr
                key={r.game.id}
                className="row-open"
                onClick={rowClick(() => go('review', { game: r.game.id }))}
              >
                <td className="game-date">{day(r.game.playedAt)}</td>
                <td className="game-type cap">{r.game.timeClass}</td>
                <td className="game-opponent">{r.game.opponent}</td>
                <td className={`game-result result-${r.game.result} cap`}>{r.game.result}</td>
                <td className="game-opening small">
                  {r.opening ?? <span className="muted">Unknown</span>}
                </td>
                <td className="game-moves">{r.moves}</td>
                {r.accuracy === null ? (
                  <td className="game-accuracy muted">Not analyzed yet</td>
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

/** What the list adds up to, for the games that fit the filters. */
function GamesFacts({ rows, filtered }: { rows: GameRow[]; filtered: boolean }) {
  if (!rows.length) return <p>No game fits these filters.</p>;
  const n = (result: string) => rows.filter((r) => r.game.result === result).length;
  const [wins, draws, losses] = [n('win'), n('draw'), n('loss')];
  const accuracy = averageAccuracy(rows);
  return (
    <p className="games-facts" aria-live="polite">
      {filtered && (
        <strong>
          {rows.length.toLocaleString()} {rows.length === 1 ? 'game fits.' : 'games fit.'}
        </strong>
      )}
      <ScoreBar wins={wins} draws={draws} losses={losses} />
      <span>
        {wins.toLocaleString()} won, {draws.toLocaleString()} drawn, {losses.toLocaleString()} lost
      </span>
      {accuracy !== null && <span className="muted">{accuracy}% average accuracy</span>}
    </p>
  );
}
