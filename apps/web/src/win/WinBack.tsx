import type { ReactNode } from 'react';
import { sideToMove, terminationOf, WIN_BACK_MOVES } from '@movetrace/core';
import { day } from '../ui/dates';
import { hrefFor } from '../ui/nav';
import type { SlippedGame } from './slipped-wins';
import { Board, MoveInput } from '../board/Board';
import { BoardStage, useRoomBesideBoard } from '../board/BoardStage';
import { moveNo, plural } from '../dejavu/text';
import { BoardStatus, LineSteps, Reasons } from '../puzzles/puzzle-parts';
import { useWinBack } from './useWinBack';

/** The board and the panel of "Win it back" (D-525), in the same parts as a drill (D-474). */
export function WinBack({
  slipped,
  top,
  side,
  onAgain,
  onNext,
  nextKnown,
}: {
  slipped: SlippedGame;
  /** The page title, and the list of games, for the board layout. */
  top: ReactNode;
  side: ReactNode;
  onAgain: () => void;
  /** On to another game, if there is one. */
  onNext?: () => void;
  /** False while the other games are still looked up: the button keeps its place. */
  nextKnown: boolean;
}) {
  const w = useWinBack(slipped);
  const roomBeside = useRoomBesideBoard();
  const { game, slip } = slipped;
  const yours = w.phase === 'yours';
  const done = w.phase === 'done';
  const percent = `${Math.round(w.win)}%`;

  const steps = (
    <>
      <LineSteps done={w.held} total={WIN_BACK_MOVES} />
      <span>
        Move {w.held + 1} of {WIN_BACK_MOVES}, {percent} to win
      </span>
    </>
  );
  /** What it took. */
  const help = [w.slips > 0 && plural(w.slips, 'slip'), w.helped && 'a hint'].filter(Boolean);
  const status = done ? (
    <BoardStatus
      side={game.color}
      tone={help.length ? 'helped' : 'right'}
      title={w.mate ? 'Checkmate, won back' : 'Won back'}
      testId="win-done"
    >
      {help.length
        ? `With ${help.join(' and ')}, so it comes up again later.`
        : w.mate
          ? 'Without a single slip.'
          : `Still winning after ${WIN_BACK_MOVES} moves, without a single slip.`}
    </BoardStatus>
  ) : w.phase === 'notWon' ? (
    <BoardStatus side={game.color} title="This one was not won after all">
      A closer look gives you {percent}. It is off the list.
    </BoardStatus>
  ) : w.phase === 'reply' ? (
    <BoardStatus side={game.color} tone="right" title="Still winning">
      Stockfish answers...
    </BoardStatus>
  ) : yours && w.slipped && w.help === 'none' ? (
    <BoardStatus
      side={game.color}
      tone="wrong"
      title={`${w.slipped.san} lets the win slip`}
      testId="win-slip"
    >
      You have it back. Find a move that keeps the win.
    </BoardStatus>
  ) : (
    <BoardStatus side={game.color} title={w.held === 0 ? 'Win this game' : 'Your turn again'}>
      {w.phase === 'loading' ? (
        <span className="status-wait">Stockfish takes a look first...</span>
      ) : w.phase === 'checking' ? (
        <span className="status-wait">Checking your move...</span>
      ) : w.help === 'hint' ? (
        'Move the ringed piece.'
      ) : w.help === 'answer' ? (
        'The arrow shows it.'
      ) : (
        steps
      )}
    </BoardStatus>
  );

  /** What happened in the game. Before the end it would give the exercise away. */
  const lost = w.plies[slip]!;
  const ending = terminationOf(game.pgn);
  const story = (
    <p data-testid="win-story">
      {sideToMove(lost.fenBefore) === game.color
        ? `In the game you played ${moveNo(slip)} ${lost.san}, and your winning chance went from ${Math.round(slipped.before)}% to ${Math.round(slipped.after)}%.`
        : `In the game you were still winning at the end${ending ? ` (${ending})` : ''}.`}{' '}
      <a href={hrefFor('review', { game: game.id, ply: String(slip) })}>See it in the review</a>
    </p>
  );

  return (
    <BoardStage
      top={
        roomBeside ? (
          top
        ) : (
          <>
            <h1 className="sr-only">Win it back</h1>
            {status}
          </>
        )
      }
      side={side}
      panelLabel="Win it back"
      board={
        <Board
          size="large"
          fen={w.refusedBoard?.fen ?? w.shown.fen}
          orientation={game.color}
          lastMove={w.refusedBoard ? w.refusedBoard.lastMove : w.shown.lastMove}
          badge={w.refusedBoard?.badge}
          onMove={yours && !w.refusedBoard ? w.answer : undefined}
          moveInput={false}
          hint={yours && w.help === 'hint' ? w.turn?.bestUci?.slice(0, 2) : null}
          arrow={yours && w.help === 'answer' ? w.turn?.bestUci : null}
          celebrate={done && !help.length}
          label={`Your game against ${game.opponent}. You play ${game.color}.`}
        />
      }
      actions={
        <div className="action-row">
          {done ? (
            <button type="button" className="secondary" onClick={onAgain}>
              Play it again
            </button>
          ) : (
            <button
              type="button"
              className="secondary"
              onClick={w.showHelp}
              disabled={!yours || w.help === 'answer'}
              title="Then this game comes up again later"
            >
              {w.help === 'none' ? 'Hint' : 'Show the move'}
            </button>
          )}
          {(onNext || !nextKnown) && (
            <button
              type="button"
              className={done || w.phase === 'notWon' ? undefined : 'secondary'}
              onClick={onNext}
              disabled={!onNext}
              data-testid="win-next"
            >
              {done || w.phase === 'notWon' ? 'Next game' : 'Another game'}
            </button>
          )}
        </div>
      }
      panel={
        <div
          className="spot-panel"
          data-testid="win-back"
          data-phase={w.phase}
          data-held={w.held}
          data-best={w.turn?.bestUci}
        >
          {roomBeside && status}
          <p>
            You were winning against {game.opponent} on {day(game.playedAt)}, and{' '}
            {game.result === 'draw' ? 'drew' : 'lost'}.
            {!done && ` Stay winning for ${WIN_BACK_MOVES} moves, or give mate.`}
          </p>
          {done && story}
          {w.slipped && <Reasons why={w.slipped.why} />}
          {w.problem && (
            <p className="error" role="alert">
              {w.problem}
            </p>
          )}
          {w.phase === 'loading' && w.problem && (
            <button type="button" onClick={w.retry}>
              Try again
            </button>
          )}
          {w.turn && !done && <MoveInput fen={w.turn.fen} onMove={(uci) => void w.answer(uci)} />}
        </div>
      }
    />
  );
}
