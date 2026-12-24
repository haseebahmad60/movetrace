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
import { DEEP_SCAN, DEFAULT_DEPTH } from '../../engine/settings';
import { hrefFor } from '../../nav';
import { LabelIcon } from './labels';

interface Props {
  game: Game;
  /** A finished deep scan of this game is saved. */
  ready: boolean;
  /** The review on the page is the deep one. */
  showing: boolean;
  onShow: (deep: boolean) => void;
  normal: GameReview;
  review: GameReview;
  changes: VerdictChange[];
  you: Color;
  onPick: (ply: number) => void;
}

/** Start, follow and read the deep scan of one game (D-370 to D-372). */
export function DeepScanCard(props: Props) {
  const { game, ready, showing, onShow } = props;
  const run = useDeepScan();
  const analysis = useAnalysisRun();
  const mine = run?.game.id === game.id ? run : null;
  const finished = mine?.status === 'done';
  // Seen here, so the header needs no reminder.
  useEffect(() => {
    if (finished) dismissDeepScan();
  }, [finished]);

  return (
    <div className="deep-scan" data-testid="deep-scan">
      {mine?.status === 'running' ? (
        <>
          <h2>Deep scan</h2>
          <progress value={mine.done} max={mine.total || 1} aria-label="Deep scan progress" />
          <p className="small">
            {mine.done} of {mine.total || '...'} positions
            {mine.minutesLeft !== null && `, about ${mine.minutesLeft} min left`}. You can read the
            review or open another page. Keep this tab open.
          </p>
          <button type="button" className="secondary small-button" onClick={stopDeepScan}>
            Stop
          </button>
        </>
      ) : showing ? (
        <Result {...props} />
      ) : ready ? (
        <>
          <h2 role="status">The deep scan is ready</h2>
          <button type="button" onClick={() => onShow(true)} data-testid="show-deep">
            Show the deep scan
          </button>
        </>
      ) : (
        <>
          <h2>Not sure about a verdict?</h2>
          {mine?.status === 'failed' && (
            <p className="error small" role="alert">
              The deep scan stopped: {mine.message}. What it finished is kept.
            </p>
          )}
          <p className="small">
            A deep scan looks {DEEP_SCAN.depth} half-moves ahead instead of {DEFAULT_DEPTH}. It
            takes a minute or two on a laptop.
          </p>
          <button
            type="button"
            className="secondary"
            onClick={() => void startDeepScan(game)}
            disabled={run?.status === 'running' || analysis.running}
            data-testid="start-deep"
          >
            {mine?.status === 'failed' ? 'Try again' : 'Deep scan this game'}
          </button>
          {run?.status === 'running' ? (
            <p className="muted small">
              One at a time:{' '}
              <a href={hrefFor('review', { game: run.game.id })}>
                your game against {run.game.opponent}
              </a>{' '}
              is being scanned.
            </p>
          ) : (
            analysis.running && (
              <p className="muted small">Your games are being analyzed. Try again after that.</p>
            )
          )}
        </>
      )}
    </div>
  );
}

function Result({ normal, review, changes, you, onPick, onShow }: Props) {
  const before = normal[you].accuracy;
  const after = review[you].accuracy;
  return (
    <>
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
      <button type="button" className="secondary small-button" onClick={() => onShow(false)}>
        Show the normal scan
      </button>
    </>
  );
}
