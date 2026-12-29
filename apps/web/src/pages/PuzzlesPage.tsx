import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  capturedBy,
  isEmptyFilter,
  lineSteps,
  praiseFor,
  SESSIONS,
  summarizeSession,
  type MistakeFilter,
  type SessionId,
} from '@movetrace/core';
import { Board, MoveInput } from '../components/Board';
import { BoardPlaceholder, BoardStage, useRoomBesideBoard } from '../components/BoardStage';
import { LichessMore } from '../components/LichessMore';
import { LineButtons, LineMoves, LineStatus } from '../components/LinePanel';
import { FilterBanner, PuzzleChoices, SessionBanner } from '../components/PuzzleChoices';
import { NothingDue, RatingText } from '../components/puzzle-extras';
import {
  NextButton,
  PuzzleCount,
  PuzzleOrigin,
  PuzzleStatus,
  Reasons,
  RIGHT_FILL,
  sanOf,
  SolveButtons,
} from '../components/puzzle-parts';
import { PuzzleResult } from '../components/PuzzleResult';
import { Loading } from '../components/Slow';
import { SessionEnd } from '../components/TrainingSessions';
import { useAutoNext } from '../components/useAutoNext';
import { useLineWalk } from '../components/useLineWalk';
import { usePuzzleGame } from '../components/usePuzzleGame';
import { helpUsed, usePuzzleRun } from '../components/usePuzzleRun';
import { lineHere, type WalkLine } from '../line-walk';
import { chessComLink } from '../links';
import { go } from '../nav';
import type { PuzzleOrder } from '../puzzle-queue';
import { loadPuzzleRating, play } from '../puzzles';

export interface PuzzlesPageProps {
  /** Practice only these mistakes (a weak spot, a tactic, a deja vu pattern, a game). */
  filter?: MistakeFilter;
  onClearFilter?: () => void;
  /** A structured training session: a short set with a summary at the end. */
  session?: SessionId | null;
  /** The puzzle to start with: the one the home page shows. */
  first?: string | null;
}

const NO_FILTER: MistakeFilter = {};

/**
 * The Puzzles page. What the player did is in puzzle-state.ts, the engine and the database are
 * in usePuzzleRun.ts (D-553). Here is what it looks like.
 */
export function PuzzlesPage({
  filter = NO_FILTER,
  onClearFilter,
  session = null,
  first = null,
}: PuzzlesPageProps) {
  const [order, setOrder] = useState<PuzzleOrder>('shuffled');
  /** The last move was typed: then the box has the cursor on the next puzzle too. */
  const [typing, setTyping] = useState(false);
  /** After the puzzle: playing one of the lines on the board (D-380). */
  const walk = useLineWalk();
  const run = usePuzzleRun({ filter, session, first, order, onNew: walk.stop });
  const { state, dispatch, puzzle, preparing, refusedBoard, onMove, nextPuzzle } = run;
  const { queue, index, status, step, moveNo, played, shown, results, ended } = state;
  const { game, intro } = usePuzzleGame(puzzle, preparing);
  const summary = useMemo(() => summarizeSession(results), [results]);
  const rating = useLiveQuery(loadPuzzleRating, []);
  const roomBeside = useRoomBesideBoard();
  const auto = useAutoNext(status === 'solved' ? (puzzle?.id ?? null) : null, nextPuzzle);
  const over = status === 'solved' || status === 'failed';

  // Keyboard: N or Enter for the next puzzle once this one is over (Nielsen heuristic 7).
  useEffect(() => {
    if (!over) return;
    const onKey = (e: KeyboardEvent) => {
      // Enter on a button or link (a move of the explanation) presses that instead.
      const onControl = e.target instanceof Element && e.target.closest('button, a, select');
      // Typing a move of the line, or a letter to pick a theme, must not skip the puzzle.
      if (e.target instanceof Element && e.target.closest('.move-input, select')) return;
      if (e.key === 'n' || e.key === 'N' || (e.key === 'Enter' && !onControl)) nextPuzzle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const title = roomBeside ? (
    <div className="stage-title title-row">
      <h1>Puzzles</h1>
      {rating && <RatingText rating={rating} />}
    </div>
  ) : (
    <h1 className="sr-only">Puzzles</h1>
  );
  if (!queue)
    return (
      <section className="puzzle">
        <BoardStage
          top={
            <>
              {title}
              {!roomBeside && <div className="board-status" />}
            </>
          }
          board={<BoardPlaceholder />}
          panelLabel="Puzzle"
          panel={<Loading what="Puzzles" />}
        />
      </section>
    );

  if (session && (ended || !queue.length))
    return (
      <section className="page-column">
        <h1>Puzzles</h1>
        <SessionEnd
          session={session}
          summary={summary}
          empty={!ended && summary.attempted === 0}
          filter={filter}
        />
      </section>
    );

  const focus = !isEmptyFilter(filter);
  const sessionDef = SESSIONS.find((s) => s.id === session);
  const banner = sessionDef ? (
    <SessionBanner
      session={sessionDef}
      filter={filter}
      brief={!roomBeside}
      onEnd={() => dispatch({ type: 'ended' })}
    />
  ) : (
    focus && <FilterBanner filter={filter} puzzles={queue.length} onClear={onClearFilter} />
  );
  const choices = !session && <PuzzleChoices filter={filter} order={order} onOrder={setOrder} />;

  if (!puzzle || !step)
    return (
      <section className="page-column">
        <h1>Puzzles</h1>
        {banner}
        {queue.length || focus ? (
          <>
            <div className="panel">
              <p>
                {queue.length
                  ? 'That was the last one. Solved puzzles come back after 1 day, 3 days, then longer.'
                  : 'No puzzle fits this choice.'}
              </p>
              <LichessMore filter={filter} />
              <button type="button" className="secondary" onClick={() => go('overview')}>
                What should I do next?
              </button>
            </div>
            {choices}
          </>
        ) : (
          <NothingDue choices={choices} />
        )}
      </section>
    );

  const side = puzzle.fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const solving = status === 'solving';
  const introPlaying = !!intro?.playing;
  /**
   * The current step, or after a right move (or one being checked) the position after it.
   * After a wrong move the board stays on the step and an arrow shows the best move.
   */
  const boardFen =
    walk.fen ??
    shown?.steps[shown.index]!.fen ??
    (status === 'failed' || solving || !played ? step.fen : play(step.fen, played).fen());
  /** The line on the board, or the engine's: a piece moved after the puzzle goes on with it. */
  const lines: WalkLine[] = over
    ? [{ start: puzzle.fen, steps: shown?.steps ?? lineSteps(puzzle.fen, puzzle.line) }]
    : [];
  const canFollow = over && !walk.active && lineHere(lines, boardFen) !== null;
  const follow = (uci: string) => {
    const here = lineHere(lines, boardFen, uci);
    if (!here) return;
    dispatch({ type: 'shown', move: null });
    walk.begin(here.line, here.done, uci);
  };
  const usedHelp = helpUsed(state);
  const praise =
    status === 'solved'
      ? praiseFor({
          fen: puzzle.fen,
          moves: state.line,
          line: puzzle.line,
          playedUci: puzzle.playedUci,
          usedHelp,
          previous: intro?.move && {
            uci: intro.move.uci,
            captured: capturedBy(intro.move.fenBefore, intro.move.uci),
          },
        })
      : null;

  const puzzleStatus = walk.active ? (
    <LineStatus walk={walk} />
  ) : (
    <PuzzleStatus
      side={side}
      phase={status}
      answer={sanOf(step.fen, step.bestUci)}
      praise={praise}
      goodMoves={moveNo === 1 ? puzzle.goodMoves : undefined}
      helped={usedHelp}
      refused={state.refused}
      hinted={state.hint !== null}
    >
      <PuzzleCount no={index + 1} of={queue.length} move={moveNo} moves={puzzle.moves} />
    </PuzzleStatus>
  );

  /** What the board shows, the first of these that is going on. */
  const board = refusedBoard
    ? { ...refusedBoard, arrow: null }
    : walk.active
      ? { fen: boardFen, lastMove: walk.lastMove, badge: walk.badge, arrow: walk.arrow }
      : introPlaying
        ? { fen: intro!.move!.fenBefore, lastMove: null, badge: null, arrow: null }
        : {
            fen: boardFen,
            lastMove: shown
              ? shown.steps[shown.index]!.uci
              : status === 'failed'
                ? null
                : (state.lastMove ?? (moveNo === 1 ? (intro?.move?.uci ?? null) : null)),
            badge:
              (status === 'replying' || status === 'solved') && played && !shown
                ? { square: played.slice(2, 4), text: '✓', fill: RIGHT_FILL }
                : null,
            arrow: status === 'failed' && !shown ? step.bestUci : null,
          };
  const move = refusedBoard
    ? undefined
    : solving && !introPlaying
      ? onMove
      : canFollow
        ? follow
        : walk.onMove;

  return (
    <section
      className="puzzle"
      data-testid="puzzle"
      data-fen={step.fen}
      data-best={step.bestUci}
      data-status={introPlaying ? 'intro' : status}
    >
      <BoardStage
        top={
          <>
            {title}
            {banner}
            {!roomBeside && puzzleStatus}
          </>
        }
        board={
          intro ? (
            <Board
              {...board}
              key={puzzle.id}
              size="large"
              moveInput={false}
              orientation={side}
              onMove={move}
              celebrate={status === 'solved'}
              hint={solving ? state.hint : null}
              label={
                intro.move && moveNo === 1
                  ? `Puzzle position. Your opponent just played ${sanOf(intro.move.fenBefore, intro.move.uci)}.`
                  : undefined
              }
            />
          ) : (
            <BoardPlaceholder>
              {preparing && <p className="muted">Getting the puzzle ready...</p>}
            </BoardPlaceholder>
          )
        }
        actions={
          walk.active ? (
            <LineButtons walk={walk} />
          ) : over ? (
            <NextButton auto={auto} onNext={nextPuzzle}>
              {session && index + 1 >= queue.length ? 'Finish the session' : 'Next puzzle'}
            </NextButton>
          ) : (
            <SolveButtons
              hinted={state.hint !== null}
              busy={!solving}
              onHint={() => dispatch({ type: 'hinted' })}
              onAnswer={run.showAnswer}
              onSkip={run.skip}
            />
          )
        }
        panelLabel="Puzzle"
        panel={
          <>
            {roomBeside && puzzleStatus}
            {state.problem && (
              <p className="error" role="alert">
                {state.problem}
              </p>
            )}
            {!over ? (
              <>
                {(puzzle.dejaVu || puzzle.tried) && (
                  <p className="muted small">
                    {puzzle.dejaVu && 'Deja vu: you keep getting positions like this one. '}
                    {puzzle.tried && 'You tried this one before. It is back so it sticks.'}
                  </p>
                )}
                {state.refused && <Reasons why={state.refused.why} />}
                {/* Always there, so the cursor stays in it from one move to the next. */}
                <MoveInput
                  fen={step.fen}
                  autoFocus={typing}
                  onMove={(uci) => {
                    setTyping(true);
                    void onMove(uci);
                  }}
                />
                {game && <PuzzleOrigin puzzle={puzzle} game={game} />}
              </>
            ) : walk.active ? (
              <LineMoves walk={walk} />
            ) : (
              <PuzzleResult
                puzzle={puzzle}
                step={step}
                state={state}
                praise={praise}
                gameUrl={chessComLink(game)}
                onShow={(m) => dispatch({ type: 'shown', move: m })}
                onPlay={(steps) => {
                  dispatch({ type: 'shown', move: null });
                  walk.begin({ start: puzzle.fen, steps });
                }}
              />
            )}
          </>
        }
        side={
          <>
            {!roomBeside && rating && <RatingText rating={rating} />}
            {choices}
          </>
        }
      />
    </section>
  );
}
