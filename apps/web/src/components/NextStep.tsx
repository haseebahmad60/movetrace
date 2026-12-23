import { describeWaiting } from '@movetrace/core';
import { defaultPoolSize } from '../engine/analyze';
import { measuredSecondsPerGame, minutesLeft, startAnalysis, useAnalysisRun } from '../engine/run';
import { useState } from 'react';
import { importSample } from '../importer';
import { go } from '../nav';
import type { Overview } from '../stats';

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
      <div className="card next-step" data-testid="next-step">
        <strong>
          Analyzing your games: {run.progress.done} of {run.progress.total} done
          {left !== null && `, about ${left} min left`}.
        </strong>
        <p className="muted">
          Stockfish runs on your computer, so keep this tab open. You can look around meanwhile.
        </p>
        <button type="button" onClick={() => go('games')}>
          See progress
        </button>
      </div>
    );
  }

  if (!o.games)
    return (
      <div className="card next-step" data-testid="next-step">
        <strong>Step 1 of 3: import your games from Chess.com.</strong>
        <p className="muted">
          Then Movetrace analyzes them and turns your mistakes into puzzles. Nothing to install, no
          account needed.
        </p>
        <div className="row">
          <button type="button" onClick={() => go('import')}>
            Import games
          </button>
          <SampleButton />
        </div>
      </div>
    );

  const waiting = o.waiting.due + o.waiting.fresh > 0;

  // Puzzles first: a player with years of games would otherwise be told to analyze for
  // weeks and never to train (D-192).
  if (o.pending.length && !waiting) {
    const batch = o.pending.slice(0, nextBatch(o.games - o.pending.length));
    return (
      <div className="card next-step" data-testid="next-step">
        <strong>
          Step 2 of 3: analyze your games. {o.pending.length}{' '}
          {o.pending.length === 1 ? 'game is' : 'games are'} waiting.
        </strong>
        <p className="muted">
          Stockfish checks every move to find your blunders, mistakes and missed wins. About{' '}
          {estimateMinutes(batch.length)} min for {batch.length} games on this computer.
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
      </div>
    );
  }

  if (waiting) {
    const batch = o.pending.slice(0, BATCH);
    return (
      <div className="card next-step" data-testid="next-step">
        <strong>
          Step 3 of 3: train on your own mistakes. Waiting: {describeWaiting(o.waiting)}.
        </strong>
        <p className="muted">
          Each one is a position where you went wrong. Find the better move.
          {o.waiting.due > 0 && ' Reviews come first, so you see the ones you missed again.'}
        </p>
        <div className="row">
          <button type="button" onClick={() => go('puzzles')}>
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
        {batch.length > 0 && (
          <p className="muted small">
            {o.pending.length} {o.pending.length === 1 ? 'game is' : 'games are'} not analyzed yet.
            {batch.length > 1 && ` The newest ${batch.length} take`}
            {batch.length === 1 && ' It takes'} about {estimateMinutes(batch.length)} min on this
            computer.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="card next-step" data-testid="next-step">
      <strong>All caught up.</strong>
      <p className="muted">
        Play some games, then add them with &quot;Import newest games&quot; above. Puzzles you
        solved come back on a schedule.
      </p>
    </div>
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
