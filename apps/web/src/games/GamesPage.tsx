import { useLiveQuery } from 'dexie-react-hooks';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { moveCount, openingFamily } from '@movetrace/core';
import { AnalyzeBar } from './AnalyzeBar';
import { GameFilters } from './GameFilters';
import { ImportNewest } from './ImportNewest';
import { OpenByLink } from './OpenByLink';
import { OfferOnOpen } from './OfferOnOpen';
import { GamesLine } from '../progress/StatTiles';
import { GamesSummary } from './GamesSummary';
import { DeepScanLink, isLongGame } from '../review/DeepScanLink';
import { LabelIcon } from '../review/labels';
import { NothingYet } from '../ui/NothingYet';
import { Loading } from '../ui/Slow';
import { day } from '../ui/dates';
import { isTouch } from '../ui/screen-on';
import { checkBrilliant, useBrilliantCheck } from '../engine/brilliant-check';
import { deepScannedGames } from '../engine/deep';
import { DEFAULT_DEPTH } from '../engine/settings';
import { ENGINE_NAME } from '../engine/engine';
import {
  gameFilterFrom,
  gameFilterParams,
  isFiltered,
  matchesGame,
  type GameFilter,
} from './game-filter';
import { go, hrefFor, replaceParams, rowClick } from '../ui/nav';
import { withScores, type GameRow } from '../progress/stats';
import { scopedGamesNewestFirst } from '../data/scope';
import { useKept } from '../ui/visits';

const PAGE_ROWS = 300;
const FIRST_ROWS = 40;

/** Accuracy bands for color: the same cut-offs many players know from Lichess reviews. */
function accuracyClass(a: number): string {
  if (a >= 85) return 'acc-good';
  if (a >= 70) return 'acc-ok';
  return 'acc-poor';
}

export function GamesPage({ params }: { params: URLSearchParams }) {
  // In two steps: an analysis changes the second one only, game after game (D-532).
  const games = useLiveQuery(scopedGamesNewestFirst);
  const all = useLiveQuery(() => games && withScores(games), [games]);
  const filter = useMemo(() => gameFilterFrom(params), [params]);
  const deepScanned = useLiveQuery(deepScannedGames, []);
  // Long lists render in pages of 300 rows, so 2,000+ games stay quick to show.
  const [shown, setShown] = useKept('rows', PAGE_ROWS);

  const analyzedGames = all?.filter((r) => r.analyzed).length;
  useEffect(() => {
    if (analyzedGames) void checkBrilliant();
  }, [analyzedGames]);
  const looking = useBrilliantCheck();

  if (!all) return <Loading what="The Games page" title="Games" />;

  if (!all.length)
    return (
      <section>
        <h1>Games</h1>
        <NothingYet>Your games will be listed here, with how well you played in each.</NothingYet>
      </section>
    );

  const filtered = isFiltered(filter);
  const rows = all.filter((r) =>
    matchesGame(filter, r.game, r.analyzed, r.slipPly !== null, r.brilliant !== null),
  );
  const show = (next: GameFilter) => {
    setShown(PAGE_ROWS);
    replaceParams('games', gameFilterParams(next));
  };
  const waiting = all.filter((r) => !r.analyzed).map((r) => r.game);
  const analyzed = all.length - waiting.length;

  return (
    <section>
      <div className="title-row">
        <h1>Games</h1>
        <ImportNewest />
      </div>
      <div className="games-top">
        <GamesLine games={all.length} analyzed={analyzed} />
        <LinkBox />
      </div>

      <AnalyzeBar
        pending={waiting.filter((g) => matchesGame(filter, g, false))}
        analyzed={analyzed}
        filtered={filtered}
        oneKind={filter.timeClass !== undefined}
        recheck={all.filter((r) => r.recheck).map((r) => r.game)}
      />
      <OfferOnOpen />

      <GameFilters filter={filter} rows={all} onChange={show} />
      {filter.brilliant && looking && (
        <p className="muted small" role="status">
          Looking for brilliant moves in the games analyzed before: {looking.done.toLocaleString()}{' '}
          of {looking.total.toLocaleString()}.
        </p>
      )}
      <GamesSummary
        rows={rows}
        filter={filter}
        filtered={filtered}
        onShowSlipped={() => show({ ...filter, result: 'slipped' })}
      />

      <div className="table-scroll">
        <table className="table games-table">
          <caption className="muted small table-caption">
            <span>
              Accuracy comes from {ENGINE_NAME} in your browser, at depth {DEFAULT_DEPTH} around the
              moves that change something. Chess.com uses another engine and formula, so its numbers
              differ. A deep scan looks further ahead and finds more mistakes, in a minute or two.
              It doesn&apos;t change the numbers here.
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
              <th scope="col" title="Accuracy: how close the moves were to Stockfish's, 0 to 100">
                Accuracy / theirs
              </th>
              <th scope="col">Mistakes</th>
              <th scope="col">
                <span className="sr-only">Review and analysis</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <GameLines rows={rows.slice(0, shown)} deepScanned={deepScanned} />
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

/** The first screen at once, and the rest as soon as the browser has a moment. */
function GameLines({
  rows,
  deepScanned,
}: {
  rows: readonly GameRow[];
  deepScanned: ReadonlySet<string> | undefined;
}) {
  const drawn = useDeferredValue(rows.length, FIRST_ROWS);
  return rows
    .slice(0, drawn)
    .map((r) => <GameLine key={r.game.id} row={r} deepScanned={!!deepScanned?.has(r.game.id)} />);
}

/**
 * One game of the list. Its moves are read here, so only for the lines on the page. For all 4,900
 * games that stopped a slow phone for most of a second.
 */
function GameLine({ row: r, deepScanned }: { row: GameRow; deepScanned: boolean }) {
  const { game } = r;
  const { moves, opening } = useMemo(
    () => ({ moves: moveCount(game.pgn), opening: openingFamily(game.pgn) }),
    [game.pgn],
  );
  return (
    <tr className="row-open" onClick={rowClick(() => go('review', { game: game.id }))}>
      <td className="game-date">{day(game.playedAt)}</td>
      <td className="game-type cap">{game.timeClass}</td>
      <td className="game-opponent">
        <span
          className={`side side-${game.color}`}
          role="img"
          aria-label={`You had ${game.color}`}
          title={`You had ${game.color}`}
        />
        <span className="name" title={game.opponent}>
          {game.opponent}
        </span>
        {game.opponentRating !== null && (
          <span className="muted small rating"> {game.opponentRating}</span>
        )}
      </td>
      <td className="game-result">
        <span className={`result-${game.result} cap`}>{game.result}</span>
        {r.slipPly !== null && (
          <a
            className="slipped small"
            href={hrefFor('review', { game: game.id, ply: String(r.slipPly) })}
            title="Open the move where the win slipped"
          >
            was winning
          </a>
        )}
        {r.brilliant && <Brilliant game={game.id} {...r.brilliant} />}
      </td>
      <td className="game-opening small">{opening ?? <span className="muted">Unknown</span>}</td>
      <td className="game-moves">{moves}</td>
      {r.accuracy === null ? (
        <td className="game-accuracy muted" colSpan={2}>
          Not analyzed yet
        </td>
      ) : (
        <>
          <td className="game-accuracy">
            <span className={accuracyClass(r.accuracy)}>{r.accuracy}%</span>
            {r.opponentAccuracy !== null && (
              <span className="muted small"> / {r.opponentAccuracy}%</span>
            )}
          </td>
          <td className="game-mistakes">
            <Mistakes row={r} />
          </td>
        </>
      )}
      <td className="game-links">
        <a
          href={hrefFor('review', { game: game.id })}
          aria-label={`Review the game against ${game.opponent}`}
        >
          Review
        </a>
        <a
          href={hrefFor('analysis', { game: game.id })}
          aria-label={`Analysis board for the game against ${game.opponent}`}
        >
          Analysis
        </a>
        {isLongGame({ game, moves }) && <DeepScanLink game={game} ready={deepScanned} />}
      </td>
    </tr>
  );
}

/** The mark of a game with a brilliant move: whose it was, and a way to it (D-645). */
function Brilliant({ game, yours, theirs }: { game: string } & NonNullable<GameRow['brilliant']>) {
  const mark = (plies: number[], who: string, title: string) =>
    plies.length > 0 && (
      <a
        className="brilliant small"
        href={hrefFor('review', { game, ply: String(plies[0]) })}
        title={title}
        aria-label={title}
      >
        <LabelIcon label="brilliant" />
        <span className="who">
          {who}
          {plies.length > 1 && ` (${plies.length})`}
        </span>
      </a>
    );
  return (
    <>
      {mark(yours, 'you', 'Open your brilliant move')}
      {mark(theirs, 'opponent', "Open your opponent's brilliant move")}
    </>
  );
}

/**
 * The field for the link of a game. On a phone it is one press away (D-625): a game is shared to
 * the app there, and the list needs the room.
 */
function LinkBox() {
  const [open, setOpen] = useState(!isTouch());
  if (open) return <OpenByLink autoFocus={isTouch()} />;
  return (
    <button type="button" className="link-button small" onClick={() => setOpen(true)}>
      Open by link
    </button>
  );
}

/** How many mistakes you made, with a way to them. */
function Mistakes({ row }: { row: GameRow }) {
  const all = row.blunders + row.mistakes;
  if (!all) return <span className="muted">None</span>;
  return (
    <>
      <a href={hrefFor('mistakes', { game: row.game.id })}>
        {all}
        <span className="mistakes-word"> {all === 1 ? 'mistake' : 'mistakes'}</span>
      </a>
      {row.blunders > 0 && (
        <span className="small kind-blunder">
          {' '}
          ({row.blunders} {row.blunders === 1 ? 'blunder' : 'blunders'})
        </span>
      )}
    </>
  );
}
