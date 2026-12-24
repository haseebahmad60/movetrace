import type { ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DRILL_MOVES, DRILL_ROUNDS, lineSteps, type Spot } from '@movetrace/core';
import { day } from '../../dates';
import { drillOf, loadDrills } from '../../drills';
import { BoardStage } from '../BoardStage';
import { Board, MoveInput } from '../Board';
import { plural } from './text';
import { useDrill } from './useDrill';

/** The board and the panel of a drill (D-132). They sit in the page's middle and right columns. */
export function Drill({
  spot,
  top,
  side,
  onClose,
}: {
  spot: Spot;
  /** The page title, and the list of positions, for the board layout. */
  top: ReactNode;
  side: ReactNode;
  onClose: () => void;
}) {
  const d = useDrill(spot);
  const saved = useLiveQuery(() => loadDrills().then((all) => drillOf(all, spot)), [spot.key]);
  const roundDone = d.phase === 'round-done';
  const finished = roundDone && d.state !== null && d.state.clean >= DRILL_ROUNDS;
  // Before the first round ends, rounds from an earlier visit still count.
  const before = saved && saved.clean < DRILL_ROUNDS ? saved.clean : 0;
  const cleanRounds = roundDone && d.state ? d.state.clean : before;
  const open = d.phase === 'find' || d.phase === 'wrong';
  const san = (uci: string) => lineSteps(d.step.fen, [uci])[0]?.san ?? uci;

  return (
    <BoardStage
      top={top}
      side={side}
      panelLabel="Drill"
      board={
        <Board
          size="large"

          fen={d.shown.fen}
          orientation={spot.color}
          lastMove={d.shown.lastMove}
          onMove={open ? d.answer : undefined}
          moveInput={false}
          hint={open && d.help === 'hint' ? d.step.bestUci.slice(0, 2) : null}
          arrow={open && d.help === 'answer' ? d.step.bestUci : null}
          label={`Drill position. You play ${spot.color}.`}
        />
      }
      panel={
        <div
          className="spot-panel"
          data-testid="drill"
          data-phase={d.phase}
          data-step={d.moves}
          data-best={d.step.bestUci}
        >
          <h2>Drill</h2>
          <p className="drill-rounds" data-testid="drill-rounds">
            <span aria-hidden="true">
              {Array.from({ length: DRILL_ROUNDS }, (_, i) => (
                <span key={i} className={i < cleanRounds ? 'visit visit-right' : 'visit'} />
              ))}
            </span>{' '}
            {cleanRounds} of {DRILL_ROUNDS} clean rounds in a row
          </p>

          <div aria-live="polite">
            {finished ? (
              <>
                <p>
                  <strong className="result-win">Drill done.</strong>
                </p>
                <p>
                  When you reach this position in a new game, Movetrace will tell you if you played
                  it right.
                </p>
              </>
            ) : roundDone ? (
              <p>
                {d.clean ? (
                  <>
                    <strong className="result-win">Clean round.</strong>
                    {d.positionCount > 1 && ' Next, another position where you went wrong.'}
                  </>
                ) : (
                  <>
                    Round finished, but with a miss or a hint, so the count starts again. Try to
                    find every move by yourself this time.
                  </>
                )}
              </p>
            ) : (
              <>
                <p>
                  {d.moves === 0 ? (
                    <>
                      Find a good move for {spot.color === 'white' ? 'White' : 'Black'}.
                      {spot.habit && ` In your games you went wrong with ${spot.habit.san}.`}
                    </>
                  ) : (
                    'Good. The engine answered. Keep the position good.'
                  )}
                </p>
                <p className="muted small">
                  {d.positionCount > 1 && `Position ${d.positionNo} of ${d.positionCount}. `}
                  Move {d.moves + 1} of up to {DRILL_MOVES}
                </p>
              </>
            )}
            {d.phase === 'checking' && <p className="muted">Checking...</p>}
            {d.phase === 'wrong' && d.tried && (
              <div data-testid="drill-wrong">
                <p>
                  <strong className="result-loss">{san(d.tried)} isn&apos;t it.</strong> Try another
                  move.
                </p>
                <ul className="why">
                  {d.why.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            )}
            {d.problem && (
              <p className="error" role="alert">
                {d.problem}
              </p>
            )}
          </div>

          {roundDone ? (
            <div className="row">
              <button
                type="button"
                className={finished ? 'secondary' : ''}
                onClick={d.nextRound}
                data-testid="drill-next"
              >
                {finished ? 'Drill it again' : 'Next round'}
              </button>
              <button type="button" className={finished ? '' : 'secondary'} onClick={onClose}>
                Back to the position
              </button>
            </div>
          ) : (
            <>
              {open && <MoveInput fen={d.step.fen} onMove={(uci) => void d.answer(uci)} />}
              <div className="row">
                <button
                  type="button"
                  className="secondary"
                  onClick={d.showHelp}
                  disabled={!open || d.help === 'answer'}
                >
                  {d.help === 'none' ? 'Hint' : 'Show the move'}
                </button>
                <button type="button" className="secondary" onClick={onClose}>
                  Stop
                </button>
              </div>
            </>
          )}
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
