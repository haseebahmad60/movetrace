import { useEffect } from 'react';
import {
  MOVE_LABEL_TEXT,
  type Color,
  type Game,
  type GameReview,
  type VerdictChange,
} from '@movetrace/core';
import { dismissDeepScan, startDeepScan, stopDeepScan, useDeepScan } from '../../engine/deep';
import { useAnalysisRun } from '../../engine/run';
import { hrefFor } from '../../nav';
import { LabelIcon } from './labels';

/**
 * Start and follow the deep scan of a game (D-370, D-371). The button is in the row at the top
 * of the review's panel in every view, so you never have to look for it (D-373). What it has to
 * say, while it runs or when it is done, gets a line of its own under that row.
 */
export function DeepScanControl({
  game,
  ready,
  showing,
  onShow,
}: {
  game: Game;
  /** A finished deep scan of this game is saved. */
  ready: boolean;
  /** The review on the page is the deep one. */
  showing: boolean;
  onShow: (deep: boolean) => void;
}) {
  const run = useDeepScan();
  const analysis = useAnalysisRun();
  const mine = run?.game.id === game.id ? run : null;
  const finished = mine?.status === 'done';
  // Seen here, so the header needs no reminder.
  useEffect(() => {
    if (finished) dismissDeepScan();
  }, [finished]);

  if (mine?.status === 'running')
    return (
      <div className="deep-bar">
        <progress value={mine.done} max={mine.total || 1} aria-label="Deep scan progress" />
        <span className="small">
          Deep scan: {mine.done} of {mine.total || '...'}
          {mine.minutesLeft !== null && `, about ${mine.minutesLeft} min left`}
        </span>
        <button type="button" className="secondary small-button" onClick={stopDeepScan}>
          Stop
        </button>
        <span className="muted small deep-hint">
          You can go on reading or open another page. Keep this tab open.
        </span>
      </div>
    );

  if (ready)
    return (
      <div className="deep-bar">
        <span className="small" role="status">
          {showing ? 'You see the deep scan' : 'The deep scan is ready'}
        </span>
        <button
          type="button"
          className={showing ? 'secondary small-button' : 'small-button'}
          onClick={() => onShow(!showing)}
          data-testid="switch-scan"
        >
          {showing ? 'Show normal' : 'Show it'}
        </button>
      </div>
    );

  const other = run?.status === 'running' ? run.game : null;
  return (
    <>
      <button
        type="button"
        className="secondary small-button"
        title="Looks further ahead than the normal scan and finds more mistakes. Takes a minute or two on a laptop."
        onClick={() => void startDeepScan(game)}
        disabled={other !== null || analysis.running}
        data-testid="start-deep"
      >
        Deep scan
      </button>
      {mine?.status === 'failed' && (
        <p className="deep-bar error small" role="alert">
          The deep scan stopped: {mine.message}. Press Deep scan again to go on.
        </p>
      )}
      {other ? (
        <p className="deep-bar muted small">
          <span>
            One deep scan at a time:{' '}
            <a href={hrefFor('review', { game: other.id })}>your game against {other.opponent}</a>{' '}
            is being scanned.
          </span>
        </p>
      ) : (
        analysis.running && (
          <p className="deep-bar muted small">
            Your games are being analyzed. A deep scan can start after that.
          </p>
        )
      )}
    </>
  );
}

/** On the summary: what the deep scan sees differently (D-372). */
export function DeepScanResult({
  normal,
  review,
  changes,
  you,
  onPick,
}: {
  normal: GameReview;
  review: GameReview;
  changes: VerdictChange[];
  you: Color;
  onPick: (ply: number) => void;
}) {
  const before = normal[you].accuracy;
  const after = review[you].accuracy;
  return (
    <div className="deep-result" data-testid="deep-result">
      <h2>Deep scan</h2>
      <p className="small">
        {changes.length === 0
          ? 'It agrees with the normal scan about every mistake.'
          : `It changed the verdict on ${changes.length} of ${review.moves.length} moves.`}
        {before !== null && after !== null && before !== after && (
          <>
            {' '}
            Your accuracy is {after}%, not {before}%.
          </>
        )}
      </p>
      {changes.length > 0 && (
        <ul className="deep-changes">
          {changes.map(({ ply, was }) => {
            const m = review.moves[ply]!;
            return (
              <li key={ply}>
                <button type="button" className="key-moment" onClick={() => onPick(ply)}>
                  <LabelIcon label={m.label} />
                  <strong>
                    {m.moveLabel} {m.san}
                  </strong>
                  <span className="muted">{m.color === you ? 'you' : 'opponent'}</span>
                  <span className="key-moment-cost">
                    {MOVE_LABEL_TEXT[was]} → {MOVE_LABEL_TEXT[m.label]}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="muted small">
        Your stats, mistakes and puzzles stay with the normal scan, so all your games are measured
        the same way.
      </p>
    </div>
  );
}
