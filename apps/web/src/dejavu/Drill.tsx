import type { ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DRILL_MOVES, DRILL_ROUNDS, lineSteps, type Spot } from '@movetrace/core';
import { day } from '../ui/dates';
import { drillOf, loadDrills } from './drills';
import { Board, MoveInput } from '../board/Board';
import { BoardStage, useRoomBesideBoard } from '../board/BoardStage';
import { BoardStatus, Reasons } from '../puzzles/puzzle-parts';
import { plural } from './text';
import { useDrill } from './useDrill';

/** The board and the panel of a drill (D-132), in the same parts as a puzzle (D-474). */
export function Drill({
  spot,
  top,
  side,
  onClose,
  onNext,
}: {
  spot: Spot;
  /** The page title, and the list of positions, for the board layout. */
  top: ReactNode;
  side: ReactNode;
  onClose: () => void;
  /** On to the next repeated mistake, if there is one. */
  onNext?: () => void;
}) {
  const d = useDrill(spot);
  const roomBeside = useRoomBesideBoard();
  const saved = useLiveQuery(() => loadDrills().then((all) => drillOf(all, spot)), [spot.key]);
  const roundDone = d.phase === 'round-done';
  const finished = roundDone && d.state !== null && d.state.clean >= DRILL_ROUNDS;
  // Before the first round ends, rounds from an earlier visit still count.
  const before = saved && saved.clean < DRILL_ROUNDS ? saved.clean : 0;
  const cleanRounds = roundDone && d.state ? d.state.clean : before;
  const open = d.phase === 'find' || d.phase === 'wrong';
  const san = (uci: string) => lineSteps(d.step.fen, [uci])[0]?.san ?? uci;
  const you = spot.color === 'white' ? 'White' : 'Black';

  const status = finished ? (
    <BoardStatus side={spot.color} tone="right" title="Drill done">
      Movetrace tells you when you reach this in a new game.
    </BoardStatus>
  ) : roundDone && d.clean ? (
    <BoardStatus side={spot.color} tone="right" title="Clean round">
      {d.positionCount > 1
        ? 'Next, another position where you went wrong.'
        : 'Every move by yourself. Once more.'}
    </BoardStatus>
  ) : roundDone ? (
    <BoardStatus side={spot.color} tone="helped" title="Round finished">
      With a miss or a hint, so the count starts again.
    </BoardStatus>
  ) : d.phase === 'wrong' && d.tried && d.help === 'none' ? (
    <BoardStatus
      side={spot.color}
      tone="wrong"
      title={`${san(d.tried)} isn't it`}
      testId="drill-wrong"
    >
      Try another move.
    </BoardStatus>
  ) : d.phase === 'reply' ? (
    <BoardStatus side={spot.color} tone="right" title="Right!">
      The engine answers...
    </BoardStatus>
  ) : (
    <BoardStatus
      side={spot.color}
      title={d.moves === 0 ? `Find a good move for ${you}` : 'Your turn again'}
    >
      {d.phase === 'checking' ? (
        <span className="status-wait">Checking your move...</span>
      ) : d.help === 'hint' ? (
        'Move the ringed piece.'
      ) : d.help === 'answer' ? (
        'The arrow shows it.'
      ) : (
        <>
          {d.positionCount > 1 && (
            <span>
              Position {d.positionNo} of {d.positionCount}
            </span>
          )}
          <span>
            Move {d.moves + 1} of up to {DRILL_MOVES}
          </span>
        </>
      )}
    </BoardStatus>
  );

  return (
    <BoardStage
      top={
        roomBeside ? (
          top
        ) : (
          <>
            <h1 className="sr-only">Deja vu</h1>
            {status}
          </>
        )
      }
      side={side}
      panelLabel="Drill"
      board={
        <Board
          size="large"
          fen={d.refusedBoard?.fen ?? d.shown.fen}
          orientation={spot.color}
          lastMove={d.refusedBoard ? d.refusedBoard.lastMove : d.shown.lastMove}
          badge={d.refusedBoard?.badge}
          onMove={open && !d.refusedBoard ? d.answer : undefined}
          moveInput={false}
          hint={open && d.help === 'hint' ? d.step.bestUci.slice(0, 2) : null}
          arrow={open && d.help === 'answer' ? d.step.bestUci : null}
          celebrate={finished}
          label={`Drill position. You play ${spot.color}.`}
        />
      }
      actions={
        <div className="action-row">
          {roundDone ? (
            <button
              type="button"
              className={finished ? 'secondary' : undefined}
              onClick={d.nextRound}
              data-testid="drill-next"
            >
              {finished ? 'Drill it again' : 'Next round'}
            </button>
          ) : (
            <button
              type="button"
              className="secondary"
              onClick={d.showHelp}
              disabled={!open || d.help === 'answer'}
              title="Then this round doesn't count as clean"
            >
              {d.help === 'none' ? 'Hint' : 'Show the move'}
            </button>
          )}
          <button
            type="button"
            className={finished ? undefined : 'secondary'}
            onClick={finished && onNext ? onNext : onClose}
            data-testid="drill-stop"
          >
            {finished && onNext ? 'Next mistake' : roundDone ? 'Go back' : 'Stop'}
          </button>
        </div>
      }
      panel={
        <div
          className="spot-panel"
          data-testid="drill"
          data-phase={d.phase}
          data-step={d.moves}
          data-best={d.step.bestUci}
        >
          {roomBeside && status}
          <p className="drill-rounds" data-testid="drill-rounds">
            <span aria-hidden="true">
              {Array.from({ length: DRILL_ROUNDS }, (_, i) => (
                <span key={i} className={i < cleanRounds ? 'visit visit-right' : 'visit'} />
              ))}
            </span>{' '}
            {cleanRounds} of {DRILL_ROUNDS} clean rounds in a row
          </p>
          {d.moves === 0 && !roundDone && spot.habit && !d.tried && (
            <p>In your games you went wrong with {spot.habit.san}.</p>
          )}
          {d.phase === 'wrong' && <Reasons why={d.why} />}
          {d.problem && (
            <p className="error" role="alert">
              {d.problem}
            </p>
          )}
          {!roundDone && <MoveInput fen={d.step.fen} onMove={(uci) => void d.answer(uci)} />}
          {saved?.doneAt && !finished && (
            <p className="muted small">
              You finished this drill on {day(saved.doneAt)}, after {plural(saved.rounds, 'round')}{' '}
              in all.
            </p>
          )}
        </div>
      }
    />
  );
}
