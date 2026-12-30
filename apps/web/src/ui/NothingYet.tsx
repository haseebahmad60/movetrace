import { useLiveQuery } from 'dexie-react-hooks';
import type { ReactNode } from 'react';
import type { TimeClass } from '@movetrace/core';
import { startAnalysis, useAnalysisRun } from '../engine/run';
import { go } from './nav';
import { loadHomeStart } from '../progress/stats';
import { estimateMinutes, nextBatch, DemoButton } from '../home/NextStep';
import { FetchGames, WhereGamesAre } from '../games/FetchGames';

/**
 * What a page says while it has nothing to show (D-478): `children` says what will be here,
 * and below it is the one step that brings it. Without games that is an import, with games
 * an analysis.
 */
export function NothingYet({
  children,
  timeClass,
}: {
  children: ReactNode;
  /** Only games of this time control count here. */
  timeClass?: TimeClass;
}) {
  const start = useLiveQuery(() => loadHomeStart(), []);
  const run = useAnalysisRun();
  if (!start) return null;
  const pending = start.pending.filter((g) => !timeClass || g.timeClass === timeClass);
  const batch = pending.slice(0, nextBatch(start.analyzed));
  const games = (n: number) => `${timeClass ? `${timeClass} ` : ''}${n === 1 ? 'game' : 'games'}`;
  return (
    <div className="panel nothing-yet" data-testid="nothing-yet">
      <p>{children}</p>
      {start.toFetch.length ? (
        <>
          <p className="muted">
            Your games are not on this device yet. <WhereGamesAre />
          </p>
          <FetchGames names={start.toFetch} />
        </>
      ) : !start.games ? (
        <>
          <p className="muted">Start with your games from Chess.com.</p>
          <div className="row">
            <button type="button" onClick={() => go('import')}>
              Import games
            </button>
            <DemoButton />
          </div>
        </>
      ) : run.running && run.progress ? (
        <>
          <p className="muted">
            Your games are being analyzed: {run.progress.done} of {run.progress.total} done.
          </p>
          <button type="button" onClick={() => go('games')}>
            See progress
          </button>
        </>
      ) : batch.length ? (
        <>
          <p className="muted">
            {pending.length} {games(pending.length)} {pending.length === 1 ? 'is' : 'are'} waiting
            for analysis.{' '}
            {batch.length < pending.length ? `The newest ${batch.length} take` : 'That takes'} about{' '}
            {estimateMinutes(batch.length)} min.
          </p>
          <button
            type="button"
            onClick={() => {
              startAnalysis(batch);
              go('games');
            }}
          >
            Analyze {batch.length < pending.length && 'the newest '}
            {batch.length} {games(batch.length)}
          </button>
        </>
      ) : (
        <button type="button" onClick={() => go('import')}>
          Import more games
        </button>
      )}
    </div>
  );
}
