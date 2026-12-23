import { describeWaiting } from '@movetrace/core';
import { defaultPoolSize } from '../engine/analyze';
import { measuredSecondsPerGame, minutesLeft, startAnalysis, useAnalysisRun } from '../engine/run';
import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { importSample } from '../importer';
import { go, hrefFor } from '../nav';
import { loadProgress } from '../progress';
import type { Overview } from '../stats';
import { Trace } from './Trace';

/** The board is a big part of the code, so the text and the button don't wait for it (D-068). */
const HomeBoard = lazy(() => import('./HomeBoard'));

/** About how long one game takes on one engine worker, from the Phase B benchmark. */
const SECONDS_PER_GAME = 23;
/** Analyze at most this many games per click, newest first, so the first results come fast. */
export const BATCH = 50;
/**
 * The first run is short: the newest 10 games, so the first puzzles show up within a
 * minute or two. Later runs take BATCH at a time.
 */
export const FIRST_BATCH = 10;

/** How many games the next run should take: FIRST_BATCH until some game is analyzed. */
export function nextBatch(analyzed: number): number {
  return analyzed ? BATCH : FIRST_BATCH;
}

/**
 * Minutes for this many games. It uses the speed measured on this computer in the last
 * run (see measuredSecondsPerGame), and the benchmark guess only before any run.
 */
export function estimateMinutes(games: number): number {
  const perGame = measuredSecondsPerGame() ?? SECONDS_PER_GAME / defaultPoolSize();
  return Math.max(1, Math.round((games * perGame) / 60));
}

/** What the board shows before there are games: the start of the Fried Liver Attack. */
const SAMPLE_FEN = 'r1bqkb1r/ppp2ppp/2n2n2/3pp1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 0 5';

/** The green top of the home page: one position, and beside it the one thing to do. */
function Felt({
  position,
  children,
}: {
  position?: { fen: string; color: 'white' | 'black'; label: string; href?: string };
  children: ReactNode;
}) {
  const board = position && (
    <Suspense fallback={<div className="board-wrap" />}>
      <HomeBoard fen={position.fen} color={position.color} label={position.label} />
    </Suspense>
  );
  return (
    <div className="felt">
      <div className={position ? 'felt-inner' : 'felt-inner no-board'} data-testid="next-step">
        <div className="felt-text">{children}</div>
        {position && (
          <div className="felt-board">
            {position.href ? <a href={position.href}>{board}</a> : board}
          </div>
        )}
      </div>
    </div>
  );
}

/** Today's goal as a trace of dots. */
function Today() {
  const progress = useLiveQuery(() => loadProgress(), []);
  if (!progress) return <p className="felt-today" />;
  const { solved, goal } = progress.today;
  return (
    <p className="felt-today">
      <Trace done={solved} total={goal} />
      {solved >= goal
        ? `${solved} solved today, goal met`
        : `${solved} of ${goal} puzzles solved today`}
    </p>
  );
}

/**
 * Tells the player the one thing to do next, with a button that does it.
 * This is the answer to "I imported my games and nothing happened": the app always
 * says where you are in import, analyze, train (Nielsen heuristics 1 and 6).
 */
export function NextStep({ o }: { o: Overview }) {
  const run = useAnalysisRun();

  if (run.running && run.progress) {
    const left = minutesLeft(run.progress);
    return (
      <Felt>
        <h1>Analyzing your games</h1>
        <progress value={run.progress.done} max={run.progress.total} aria-label="Games analyzed" />
        <p>
          {run.progress.done} of {run.progress.total} done
          {left !== null && `, about ${left} min left`}. Stockfish runs on your computer, so keep
          this tab open. You can look around meanwhile.
        </p>
        <button type="button" onClick={() => go('games')}>
          See progress
        </button>
      </Felt>
    );
  }

  if (!o.games)
    return (
      <Felt
        position={{
          fen: SAMPLE_FEN,
          color: 'white',
          label: 'An example position. Your own mistakes will show up here.',
        }}
      >
        <h1>Train on the mistakes you keep making</h1>
        <p>
          Step 1 of 3: import your games from Chess.com. Then Movetrace analyzes them and turns your
          mistakes into puzzles. Nothing to install, no account needed.
        </p>
        <div className="row">
          <button type="button" onClick={() => go('import')}>
            Import games
          </button>
          <SampleButton />
        </div>
      </Felt>
    );

  // Puzzles first: a player with years of games would otherwise be told to analyze for
  // weeks and never to train (D-192).
  if (o.pending.length && !o.next) {
    const batch = o.pending.slice(0, nextBatch(o.games - o.pending.length));
    return (
      <Felt>
        <h1>Analyze your games</h1>
        <p>
          Step 2 of 3. {o.pending.length} {o.pending.length === 1 ? 'game is' : 'games are'}{' '}
          waiting. Stockfish checks every move to find your blunders, mistakes and missed wins.
          About {estimateMinutes(batch.length)} min for {batch.length}{' '}
          {batch.length === 1 ? 'game' : 'games'} on this computer.
        </p>
        <button
          type="button"
          onClick={() => {
            startAnalysis(batch);
            go('games');
          }}
        >
          Analyze {batch.length === o.pending.length ? 'them' : `the newest ${batch.length}`}
        </button>
      </Felt>
    );
  }

  if (o.next) {
    const batch = o.pending.slice(0, BATCH);
    const m = o.next;
    const game = o.rows.find((r) => r.game.id === m.gameId)?.game;
    const color = m.fenBefore.split(' ')[1] === 'b' ? 'black' : 'white';
    const side = color === 'black' ? 'Black' : 'White';
    const first = { first: m.id };
    return (
      <Felt
        position={{
          fen: m.fenBefore,
          color,
          label: `Start training with this position. ${side} to move.`,
          href: hrefFor('puzzles', first),
        }}
      >
        <h1>Find a better move for {side}</h1>
        <p>
          {game
            ? `You went wrong here against ${game.opponent} on ${new Date(game.playedAt).toLocaleDateString()}, on move ${Math.floor(m.ply / 2) + 1}.`
            : `You went wrong here on move ${Math.floor(m.ply / 2) + 1}.`}
        </p>
        <div className="row">
          <button type="button" className="big" onClick={() => go('puzzles', first)}>
            Start training
          </button>
          {batch.length > 0 && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                startAnalysis(batch);
                go('games');
              }}
            >
              Analyze {batch.length === 1 ? 'the newest game' : `the newest ${batch.length} games`}
            </button>
          )}
        </div>
        <Today />
        <p className="small">
          Waiting: {describeWaiting(o.waiting)}.
          {batch.length > 0 && (
            <>
              {' '}
              {o.pending.length} {o.pending.length === 1 ? 'game is' : 'games are'} not analyzed
              yet.
              {batch.length > 1 ? ` The newest ${batch.length} take` : ' It takes'} about{' '}
              {estimateMinutes(batch.length)} min on this computer.
            </>
          )}
        </p>
      </Felt>
    );
  }

  return (
    <Felt>
      <h1>All caught up</h1>
      <p>
        Play some games, then add them with &quot;Import newest games&quot; below. Puzzles you
        solved come back on a schedule.
      </p>
      <Today />
    </Felt>
  );
}

/**
 * "Try it with sample games": loads a month of real games that ship with the app and
 * starts the analysis, so nobody needs a Chess.com username to see it work.
 */
export function SampleButton() {
  const [state, setState] = useState<'idle' | 'loading' | string>('idle');
  return (
    <>
      <button
        type="button"
        className="secondary"
        data-testid="try-sample"
        disabled={state === 'loading'}
        onClick={() => {
          setState('loading');
          importSample()
            .then((games) => {
              startAnalysis(games);
              go('games');
            })
            .catch((err: unknown) => setState(err instanceof Error ? err.message : String(err)));
        }}
      >
        {state === 'loading' ? 'Loading sample games...' : 'Try it with sample games'}
      </button>
      {state !== 'idle' && state !== 'loading' && (
        <p className="result-loss" role="alert">
          {state}
        </p>
      )}
    </>
  );
}
