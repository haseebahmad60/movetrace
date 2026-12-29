import type { MoveStep, Praise, Puzzle } from '@movetrace/core';
import type { PuzzleState } from '../puzzle-state';
import type { LineStep } from '../puzzles';
import { PuzzleExplanation, type ShownMove } from './PuzzleExplanation';
import { Gains, PuzzleFacts } from './puzzle-extras';
import { Reasons, sanOf } from './puzzle-parts';

/** Beside the board once a puzzle is over: what it was worth, and why the moves are right or wrong. */
export function PuzzleResult({
  puzzle,
  step,
  state,
  praise,
  gameUrl,
  onShow,
  onPlay,
}: {
  puzzle: Puzzle;
  /** The position the puzzle ended with. */
  step: LineStep;
  state: PuzzleState;
  /** Null when the puzzle failed. */
  praise: Praise | null;
  gameUrl: string | null;
  onShow: (move: ShownMove | null) => void;
  onPlay: (steps: MoveStep[]) => void;
}) {
  const { status, outcome, streak, refused, played, shown } = state;
  return (
    <>
      <Gains xp={outcome?.xp ?? null} change={outcome?.rating ?? null} streak={streak} />
      {/* The game move is explained in full below. */}
      {status === 'failed' && refused && !refused.inGame && (
        <Reasons why={[`You tried ${refused.san}.`, ...refused.why]} />
      )}
      {praise && played && played !== step.bestUci && (
        <p data-testid="also-good">
          {sanOf(step.fen, played)} is just about as good. Stockfish&apos;s first choice was{' '}
          {sanOf(step.fen, step.bestUci)}.
        </p>
      )}
      <p>
        {praise?.versusGame}{' '}
        {outcome?.schedule && <span data-testid="schedule">{outcome.schedule}</span>}
      </p>
      <PuzzleExplanation
        key={puzzle.id}
        puzzleId={puzzle.id}
        shown={shown}
        onShow={onShow}
        onPlay={onPlay}
        gameUrl={gameUrl}
      />
      <PuzzleFacts puzzle={puzzle} rated={!!outcome?.rating} />
    </>
  );
}
