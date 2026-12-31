import { useState } from 'react';
import { usePref } from '../settings/prefs';
import { AnalyzeOnly, gamesOfKind, ofKind } from './AnalyzeOnly';
import type { Game } from '@movetrace/core';
import { day } from '../ui/dates';
import { useDeepScan } from '../engine/deep';
import { minutesLeft, startAnalysis, stopAnalysis, useAnalysisRun } from '../engine/run';
import { go } from '../ui/nav';
import { isTouch } from '../ui/screen-on';
import { estimateMinutes, nextBatch } from '../home/NextStep';

const count = (n: number, what: string) => `${n.toLocaleString()} ${what}${n === 1 ? '' : 's'}`;

/** "4m 12s" */
function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/**
 * The analysis on the Games page: how many games wait, start it, follow it, and what it
 * found. One small box above the list (D-475).
 */
export function AnalyzeBar({
  pending: waiting,
  analyzed,
  filtered,
  oneKind,
  recheck,
}: {
  /** The games of the list that still wait, newest first. */
  pending: Game[];
  /** How many games are analyzed in all: the first run is a short one. */
  analyzed: number;
  filtered: boolean;
  /** The list shows one time control already, so that one counts. */
  oneKind: boolean;
  /** Games whose mistakes can change with today's rules. */
  recheck: Game[];
}) {
  const { running, progress: p } = useAnalysisRun();
  const deep = useDeepScan();
  const chosenKind = usePref('analyzeOnly');
  const kind = oneKind ? 'all' : chosenKind;
  const pending = ofKind(waiting, kind);
  /** What is typed in the box, null until then. A text, so it can be empty while you type. */
  const [chosen, setChosen] = useState<string | null>(null);
  const standard = nextBatch(analyzed);
  // An empty box, or zero, means the default: 10 games first, then 50.
  const limit = Math.floor(Number(chosen)) || standard;
  const batch = Math.min(limit, pending.length);
  const left = p && running ? minutesLeft(p) : null;
  /** A run that found mistakes: training on them comes before the next games. */
  const found = !running && !!p?.mistakes;

  if (!running && !p && !waiting.length && !recheck.length) return null;
  return (
    <div className="panel analyze-bar">
      {p && (
        <div role="status" data-testid="analysis-progress">
          {running && <progress value={p.done} max={p.total} aria-label="Games analyzed" />}
          <p>
            <strong>
              {running
                ? `Analyzing your games: ${p.done} of ${p.total}.`
                : p.done < p.total
                  ? `Stopped after ${p.done} of ${p.total} games.`
                  : `Done: ${count(p.total, 'game')} analyzed in ${duration(p.elapsedMs)}.`}
            </strong>{' '}
            {count(p.mistakes, 'mistake')} found{left !== null && `, about ${left} min left`}.
          </p>
          {running && (
            <p className="muted small">
              {!p.done && deep?.status === 'running'
                ? 'Your games are next: the deep scan finishes first.'
                : isTouch()
                  ? 'Your phone pauses this while it is locked or in another app. It goes on when you come back.'
                  : 'Keep this tab open. You can use the other pages meanwhile.'}
            </p>
          )}
          {p.failures.length > 0 && (
            <details className="failures">
              <summary>{count(p.failed, 'game')} could not be analyzed. Why?</summary>
              <ul>
                {p.failures.map((f) => (
                  <li key={f.gameId}>
                    <FailedGame id={f.gameId} games={waiting} />: {f.message}
                  </li>
                ))}
              </ul>
              <p className="muted small">
                They stay in the list, so the next run tries them again.
              </p>
            </details>
          )}
        </div>
      )}

      {found && (
        <button type="button" onClick={() => go('puzzles')}>
          Train on them
        </button>
      )}
      {running ? (
        <button type="button" className="secondary" onClick={stopAnalysis}>
          Stop
        </button>
      ) : (
        waiting.length > 0 && (
          <div className="analyze-choice">
            <p>
              <strong>
                {filtered && pending.length > 0 && 'In this list, '}
                {pending.length ? gamesOfKind(pending.length, kind) : `No ${kind} games`}{' '}
                {pending.length === 1 ? 'is' : 'are'} waiting for analysis.
              </strong>{' '}
              {batch > 0 && (
                <span className="muted">
                  {batch < pending.length
                    ? `The newest ${batch} take about ${estimateMinutes(batch)} min.`
                    : `That takes about ${estimateMinutes(batch)} min.`}
                </span>
              )}
            </p>
            <span className="row">
              {!oneKind && <AnalyzeOnly waiting={waiting} />}
              {batch > 0 && (
                <>
                  <input
                    type="number"
                    aria-label="Games to analyze (newest first)"
                    title="How many games, newest first"
                    min={1}
                    max={pending.length}
                    value={chosen ?? standard}
                    onChange={(e) => setChosen(e.target.value)}
                  />
                  <button
                    type="button"
                    className={found ? 'secondary' : undefined}
                    onClick={() => startAnalysis(pending.slice(0, limit))}
                  >
                    Analyze {gamesOfKind(batch, kind)}
                  </button>
                </>
              )}
            </span>
          </div>
        )
      )}

      {!running && recheck.length > 0 && (
        <div className="analyze-choice">
          <p className="small">
            {recheck.length} {recheck.length === 1 ? 'game repeats' : 'games repeat'} a position.
            Movetrace now counts that as a draw, so a new analysis can change{' '}
            {recheck.length === 1 ? 'its' : 'their'} mistakes.
          </p>
          <span className="row">
            <button type="button" className="secondary" onClick={() => startAnalysis(recheck)}>
              Analyze {recheck.length === 1 ? 'it' : 'them'} again
            </button>
            <span className="muted small">about {estimateMinutes(recheck.length)} min</span>
          </span>
        </div>
      )}
    </div>
  );
}

/** A game that failed is still waiting, so its opponent and day are known. */
function FailedGame({ id, games }: { id: string; games: Game[] }) {
  const g = games.find((x) => x.id === id);
  return <>{g ? `Against ${g.opponent}, ${day(g.playedAt)}` : id}</>;
}
