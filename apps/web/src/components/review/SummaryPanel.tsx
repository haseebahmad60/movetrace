import {
  reviewStory,
  terminationOf,
  type changedVerdicts,
  type Game,
  type GameReview,
  type MoveTime,
} from '@movetrace/core';
import { ENGINE_NAME } from '../../engine/engine';
import { chessComLink } from '../../links';
import { hrefFor } from '../../nav';
import { DeepScanResult } from './DeepScan';
import { Summary } from './Summary';

/** Beside the board on the summary: the story of the game, the numbers, and the ways on. */
export function SummaryPanel({
  game,
  review,
  normal,
  changes,
  times,
  names,
  depth,
  slipped,
  onPick,
}: {
  game: Game;
  review: GameReview;
  /** The review of the normal scan: the same one, unless the deep scan shows. */
  normal: GameReview;
  changes: ReturnType<typeof changedVerdicts>;
  times: MoveTime[];
  names: { white: string; black: string };
  depth: number;
  /** You were winning and didn't win, so the game can be won back (D-525). */
  slipped: boolean;
  onPick: (ply: number) => void;
}) {
  const you = game.color;
  const onChessCom = chessComLink(game);
  return (
    <>
      <ul className="why" data-testid="review-story">
        {reviewStory(review, {
          you,
          names,
          result: game.result,
          termination: terminationOf(game.pgn),
        }).map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      {review !== normal && (
        <DeepScanResult
          normal={normal}
          review={review}
          changes={changes}
          you={you}
          onPick={onPick}
        />
      )}
      <Summary review={review} times={times} names={names} you={you} onPick={onPick} />
      <p className="row small">
        {slipped && <a href={hrefFor('win', { game: game.id })}>Win this game back</a>}
        {onChessCom && (
          <a href={onChessCom} target="_blank" rel="noreferrer">
            Open on Chess.com
          </a>
        )}
        <a href={hrefFor('analysis', { game: game.id })}>Free analysis board</a>
      </p>
      <p className="muted small">
        Reviewed by {ENGINE_NAME} at depth {depth} in your browser. A deep scan looks further ahead
        and finds more mistakes. Chess.com uses another engine and formula, so its labels and
        accuracy will differ.
      </p>
    </>
  );
}

/** The two ways into the game from its summary. */
export function StartButtons({
  errors,
  onLearn,
  onWalk,
}: {
  /** How many errors of yours there are to learn from. */
  errors: number;
  onLearn: () => void;
  onWalk: () => void;
}) {
  return (
    <div className="review-start">
      {errors > 0 && (
        <button type="button" className="big-button" onClick={onLearn} data-testid="start-learn">
          Learn from your {errors} {errors === 1 ? 'mistake' : 'mistakes'}
        </button>
      )}
      <button
        type="button"
        className={errors ? 'secondary big-button' : 'big-button'}
        onClick={onWalk}
        data-testid="start-review"
      >
        Walk through the game
      </button>
    </div>
  );
}
