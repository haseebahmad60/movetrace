import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  betterMove,
  changedVerdicts,
  commentOnMove,
  ERROR_LABELS,
  openingVariation,
  type Color,
  type Eval,
  type Game,
  type GameReview,
  type MoveTime,
  type ReviewedMove,
  firstMoverOf,
  moverOf,
  sideToMove,
} from '@movetrace/core';
import { Board } from '../board/Board';
import { BoardStage, useRoomBesideBoard } from '../board/BoardStage';
import { EvalBar } from '../board/EvalBar';
import { LineButtons, LineMoves, LineStatus } from '../board/LinePanel';
import { PlayButtons, PlayDetails, PlayStatus } from '../board/PlayPanel';
import { BoardStatus } from '../puzzles/puzzle-parts';
import { EvalGraph, MARKED } from './EvalGraph';
import { LearnButtons, LearnDetails, LearnStatus } from './LearnPanel';
import { MoveList } from './MoveList';
import { BestStatus, errorLines, MoveNote, MoveStatus, type ShownLine } from './MoveNote';
import { KeyMoments } from './Summary';
import { type Learn } from './useLearn';
import { StepButtons } from '../board/StepButtons';
import { useLineWalk } from '../board/useLineWalk';
import { usePlayOut } from '../board/usePlayOut';
import { db } from '../data/db';
import { type GameReviewAnalysis } from '../engine/review';
import { fenAt, lineHere, type WalkLine } from '../board/line-walk';
import { pref, setPref } from '../settings/prefs';
import { useBackCloses } from '../ui/back-closes';
import { go as goTo, hrefFor } from '../ui/nav';
import { useKept } from '../ui/visits';
import { PlayerStrip } from './PlayerStrip';
import { reviewBoard } from './review-board';
import { StartButtons, SummaryPanel } from './SummaryPanel';

/** Where the review is open. The address says it, so Back goes from the moves to the summary. */
export interface Place {
  /** The move to start at: -1 is the starting position. Null is the summary. */
  ply: number | null;
  /** Finding better moves for your own mistakes. */
  learning: boolean;
}

/** One of a move's two lines, ready to play. */
type ReviewLine = WalkLine & { id: ShownLine['line'] };

/** The better line first, then what happens after the move of the game. */
function reviewLines(move: ReviewedMove): ReviewLine[] {
  const lines = errorLines(move);
  return (['best', 'game'] as const).map((id) => ({
    id,
    start: move.fenBefore,
    steps: lines[id],
  }));
}

/** The board with everything around it. */
export function ReviewView({
  game,
  review,
  normal,
  times,
  scan,
  place,
  learn,
  errors,
  slipped,
  orientation,
  tools,
}: {
  game: Game;
  review: GameReview;
  /** The review of the normal scan: the same one, unless the deep scan shows. */
  normal: GameReview;
  times: MoveTime[];
  scan: Pick<GameReviewAnalysis, 'depth' | 'positions'>;
  place: Place;
  learn: Learn;
  /** Your own errors, in game order. */
  errors: ReviewedMove[];
  /** You were winning and didn't win, so the game can be won back (D-525). */
  slipped: boolean;
  orientation: Color;
  /**
   * Back to the summary, the deep scan, and flipping the board. On a small screen they stand
   * under what is said about the move, which is what you came for (D-625).
   */
  tools: ReactNode;
}) {
  const you = game.color;
  const them: Color = you === 'white' ? 'black' : 'white';
  const roomBeside = useRoomBesideBoard();
  const view = place.learning ? 'learn' : place.ply === null ? 'summary' : 'moves';
  const last = review.moves.length - 1;
  const inGame = (ply: number) => Math.min(last, Math.max(-1, ply));
  /** -1 is the starting position; otherwise the position after move `at`. */
  const [at, setAt] = useKept('at', inGame(place.ply ?? -1));
  /** A move of an engine line on the board instead of the game's position (D-095). */
  const [shown, setShown] = useState<ShownLine | null>(null);
  const playOut = usePlayOut();
  /** Playing an engine line on the board yourself (D-380). */
  const walk = useLineWalk<ReviewLine>();
  const changes = useMemo(
    () => (review === normal ? [] : changedVerdicts(normal, review)),
    [normal, review],
  );
  const mistakes = useLiveQuery(
    () => db.mistakes.where('gameId').equals(game.id).toArray(),
    [game.id],
  );
  const motifsByPly = useMemo(
    () => new Map((mistakes ?? []).map((m) => [m.ply, m.motifs])),
    [mistakes],
  );

  // The arrow keys work at once, without a click on the board first.
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (view !== 'summary')
      root.current?.querySelector<HTMLElement>('.board-stage')?.focus({ preventScroll: true });
  }, [view]);

  const names = {
    white: you === 'white' ? game.account : game.opponent,
    black: you === 'black' ? game.account : game.opponent,
  };
  const ratings = {
    white: you === 'white' ? game.playerRating : game.opponentRating,
    black: you === 'black' ? game.playerRating : game.opponentRating,
  };

  useBackCloses(playOut.active || walk.active || shown !== null, clear);

  /** Back to the game's own position. */
  function clear() {
    playOut.stop();
    walk.stop();
    setShown(null);
  }
  function go(ply: number) {
    clear();
    setAt(inGame(ply));
  }
  /** Walks through the moves from this one on. */
  function open(ply: number) {
    if (view === 'moves') go(ply);
    else goTo('review', { game: game.id, ply: String(inGame(ply)) });
  }
  /** The position before an error, for you to play (D-181). */
  function tryMove(m: ReviewedMove, uci?: string) {
    clear();
    playOut.begin(
      {
        step: {
          fen: m.fenBefore,
          ply: m.ply,
          bestUci: m.bestUci ?? '',
          expectedWin: m.winBefore,
          // Only an error is refused when you play it again.
          ...(ERROR_LABELS.includes(m.label) && { mistakeUci: m.uci }),
        },
        you,
      },
      uci,
    );
  }
  function playLine(line: ReviewLine, done = 0, uci?: string) {
    clear();
    walk.begin(line, done, uci);
  }
  /**
   * Plays on freely from a position of a move's line, `done` moves in (D-650). The line has no
   * score for each of its moves, but good moves keep the one it starts with.
   */
  function leaveLine(m: ReviewedMove, line: ReviewLine, done: number, uci?: string) {
    if (done === 0) return tryMove(m, uci);
    const fen = fenAt(line, done);
    const win = line.id === 'best' ? m.winBefore : m.winAfter;
    clear();
    playOut.begin(
      {
        step: {
          fen,
          ply: m.ply + done,
          bestUci: line.steps[done]?.uci ?? '',
          expectedWin: sideToMove(fen) === m.color ? win : 100 - win,
        },
        you,
        lastMove: line.steps[done - 1]!.uci,
      },
      uci,
    );
  }
  /** From playing a line to choosing the moves of both sides, at the other side's turn. */
  function playBoth(m: ReviewedMove) {
    const { line, done, yourTurn } = walk;
    if (!line) return;
    setPref('bothSides', 'on');
    // The answer that is on the board already is the move you want to choose.
    leaveLine(m, line, yourTurn ? Math.max(0, done - 1) : done);
  }

  const move =
    view === 'learn' ? learn.move : view === 'moves' && at >= 0 ? review.moves[at]! : null;
  const comment = useMemo(
    () => (move ? commentOnMove(review, move.ply, { you, names }, times[move.ply]) : null),
    // names only depend on the game, like review.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [move, review, you, times],
  );
  /** The engine had a better move than this one, so it can be put on the board (D-555). */
  const hasBest = !!move && betterMove(move) !== null;
  const isError = !!move && ERROR_LABELS.includes(move.label);
  const lines = useMemo(
    () => (move && (isError || hasBest) ? errorLines(move) : null),
    [move, isError, hasBest],
  );
  const showsBest = shown?.line === 'best';
  // While you play a line, the panel and the eval bar treat it as the line on the board.
  const onLine: ShownLine | null = walk.line ? { line: walk.line.id, index: walk.done - 1 } : shown;
  const playLines = useMemo(
    () => (move && (isError || hasBest) ? reviewLines(move) : []),
    [move, isError, hasBest],
  );
  /** The lines a piece on the board can go on with: the one shown, or both. */
  const playable = playLines.filter((l) => (shown ? l.id === shown.line : isError));
  const step = shown && lines ? lines[shown.line][shown.index] : undefined;
  const nextStep = shown && lines ? lines[shown.line][shown.index + 1] : undefined;

  /** Moves worth stopping at: errors, great moves, and the end of the known opening. */
  const nextKey = review.moves.find(
    (m) => m.ply > at && (MARKED.includes(m.label) || m.ply === review.opening?.ply),
  );

  // What the board shows: a line's move, the question being asked, or the game.
  const asking = view === 'learn' && !!learn.move && !['solved', 'shown'].includes(learn.status);
  /** Before your own first move, the red arrow shows the error from the game. */
  const showError = !playOut.turns.length && !!playOut.start?.mistakeUci;
  const { fen: lineFen, lastMove: lineMove, arrow: lineArrow } = walk;
  const { fen: playFen, lastMove: playMove } = playOut;
  const { status, tried, refusedBoard } = learn;
  const board = useMemo(
    () =>
      reviewBoard({
        view,
        review,
        move,
        playing: { fen: playFen, lastMove: playMove, showError },
        line: { fen: lineFen, lastMove: lineMove, arrow: lineArrow },
        step,
        isBest: showsBest && shown.index === 0,
        nextStep,
        learn: { status, tried, refusedBoard },
      }),
    [
      view,
      review,
      move,
      playFen,
      playMove,
      showError,
      lineFen,
      lineMove,
      lineArrow,
      step,
      showsBest,
      shown,
      nextStep,
      status,
      tried,
      refusedBoard,
    ],
  );

  /** You play on from a position before which nothing of the game was changed. */
  const fromGame = playOut.start?.fen === move?.fenBefore;
  const leftGameLine =
    !!playOut.start && !fromGame && playLines[1]?.steps.some((s) => s.fen === playOut.start!.fen);
  // An engine line keeps the score it was found with: the better line that of the position
  // before the move, the other one that of the position after it.
  const evalAt = !move
    ? view === 'moves'
      ? 0
      : review.moves.length
    : onLine?.line === 'best' || view === 'learn' || (playOut.active && !leftGameLine)
      ? onLine?.line === 'game' && onLine.index >= 0
        ? move.ply + 1
        : move.ply
      : move.ply + 1;
  const evalNow: Eval | null = playOut.score ?? scan.positions[evalAt]?.eval ?? null;

  function onKey(ev: KeyboardEvent) {
    if (view === 'summary') return;
    // While you type a move, the arrows belong to the text box.
    if (ev.target instanceof HTMLInputElement) return;
    if (ev.key === 'Escape' && playOut.active) playOut.stop();
    else if (ev.key === 'Escape' && walk.active) walk.stop();
    else if (walk.active) return;
    else if (ev.key === 'Escape' && shown) setShown(null);
    else if (shown && lines) {
      const end = lines[shown.line].length - 1;
      if (ev.key === 'ArrowRight') setShown({ ...shown, index: Math.min(end, shown.index + 1) });
      else if (ev.key === 'ArrowLeft') setShown({ ...shown, index: Math.max(0, shown.index - 1) });
      else return;
    } else if (view !== 'moves') return;
    else if (ev.key === 'ArrowRight') go(at + 1);
    else if (ev.key === 'ArrowLeft') go(at - 1);
    else if (ev.key === 'Home') go(-1);
    else if (ev.key === 'End') go(last);
    else return;
    ev.preventDefault();
  }

  /**
   * A piece moved on the board (D-381). On a line, it goes on with that line. In the game,
   * the game's next move goes on in the game, the engine's choice starts its line, and any
   * other move gets an answer from the engine.
   */
  function follow(uci: string) {
    const upcoming = view === 'moves' && !shown ? review.moves[at + 1] : undefined;
    if (upcoming?.uci === uci) return go(at + 1);
    const here = lineHere(playable, board.fen, uci);
    const fits = here && here.line.steps[here.done]!.uci === uci;
    const both = pref('bothSides') === 'on';
    if (here && (fits || !upcoming))
      return both && move
        ? leaveLine(move, here.line, here.done, uci)
        : playLine(here.line, here.done, uci);
    if (!upcoming) return;
    setAt(at + 1);
    if (both) return tryMove(upcoming, uci);
    const best = reviewLines(upcoming)[0]!;
    if (best.steps[0]?.uci === uci) playLine(best, 0, uci);
    else tryMove(upcoming, uci);
  }
  const canFollow =
    !asking &&
    ((view === 'moves' && !shown && at < last) || lineHere(playable, board.fen) !== null);

  const strip = (c: Color) => {
    // The clock as it stood at this point of the game.
    const upTo = view === 'moves' ? at : view === 'learn' && move ? move.ply - 1 : last;
    const from = moverOf(upTo, firstMoverOf(game.pgn)) === c ? upTo : upTo - 1;
    return (
      <PlayerStrip
        name={names[c]}
        rating={ratings[c]}
        color={c}
        you={c === you}
        accuracy={review[c].accuracy}
        clock={from >= 0 ? (times[from]?.left ?? null) : null}
      />
    );
  };
  const top: Color = orientation === you ? them : you;
  const opening = review.opening?.name ?? openingVariation(game.pgn);
  const played = move ? `${move.moveLabel} ${move.san}` : '';

  const boardStatus =
    playOut.active && move ? (
      <PlayStatus
        playOut={playOut}
        playedSan={fromGame ? played : null}
        mine={move.color === you}
      />
    ) : walk.active ? (
      <LineStatus walk={walk} />
    ) : view === 'learn' ? (
      <LearnStatus learn={learn} errors={errors} />
    ) : move && showsBest ? (
      <BestStatus move={move} you={you} />
    ) : move && comment ? (
      <MoveStatus move={move} comment={comment} />
    ) : view === 'moves' ? (
      <BoardStatus side={you} title="Starting position">
        Step through the moves, or play them on the board.
      </BoardStatus>
    ) : (
      <BoardStatus
        side={you}
        tone={game.result === 'win' ? 'right' : game.result === 'loss' ? 'wrong' : 'ask'}
        title={`You ${game.result === 'draw' ? 'drew' : game.result === 'win' ? 'won' : 'lost'}`}
      >
        {opening}
      </BoardStatus>
    );

  const actions =
    playOut.active && move ? (
      <PlayButtons playOut={playOut} />
    ) : walk.active ? (
      <LineButtons walk={walk} onBoth={move ? () => playBoth(move) : undefined} />
    ) : view === 'learn' ? (
      <LearnButtons
        learn={{
          ...learn,
          next: () => {
            clear();
            learn.next();
          },
        }}
        errors={errors}
        gameId={game.id}
      />
    ) : view === 'moves' ? (
      <div className="action-row review-buttons">
        <StepButtons at={at} last={last} go={go} />
        <button
          type="button"
          className="secondary"
          aria-pressed={showsBest}
          disabled={!hasBest}
          title={
            hasBest || !move
              ? 'Put the best move on the board instead'
              : move.label === 'book'
                ? 'This is a known opening move'
                : 'There was no better move'
          }
          onClick={() => setShown(showsBest ? null : { line: 'best', index: 0 })}
          data-testid="show-best"
        >
          Best move
        </button>
        <button
          type="button"
          onClick={() => nextKey && go(nextKey.ply)}
          disabled={!nextKey}
          title="The next error, great move, or end of the known opening"
          data-testid="next-key"
        >
          Next key move
        </button>
      </div>
    ) : (
      <StartButtons
        errors={errors.length}
        onLearn={() => {
          if (!learn.move) learn.restart();
          goTo('review', { game: game.id, learn: '1' });
        }}
        onWalk={() => open(-1)}
      />
    );

  return (
    <section className="review-page" data-testid="review" ref={root}>
      <BoardStage
        onKeyDown={onKey}
        label={`Game replay at move ${at + 1}. Use the arrow keys to step through the moves.`}
        top={roomBeside ? strip(top) : boardStatus}
        bottom={
          roomBeside ? (
            strip(top === 'white' ? 'black' : 'white')
          ) : (
            <div className="both-players">
              {strip(you)}
              {strip(them)}
            </div>
          )
        }
        board={
          <div className="engine-board bar-left">
            <EvalBar value={evalNow} fen={board.fen} orientation={orientation} />
            <Board
              size="large"
              moveInput={false}
              fen={board.fen}
              orientation={orientation}
              lastMove={board.lastMove}
              arrows={board.arrows}
              badge={walk.badge ?? board.badge}
              hint={asking && learn.hint ? (move?.bestUci?.slice(0, 2) ?? null) : null}
              onMove={
                playOut.active
                  ? playOut.onMove
                  : asking && learn.status !== 'checking' && !learn.refusedBoard
                    ? (uci) => void learn.answer(uci)
                    : walk.active
                      ? walk.onMove
                      : canFollow
                        ? follow
                        : undefined
              }
              label={board.label}
            />
          </div>
        }
        side={
          view === 'learn' ? null : (
            <>
              <EvalGraph
                review={review}
                times={times}
                you={you}
                at={view === 'moves' ? at : null}
                onPick={open}
              />
              <KeyMoments review={review} you={you} onPick={open} />
            </>
          )
        }
        actions={actions}
        panelLabel="Game review"
        panel={
          <>
            {(roomBeside || view === 'summary') && tools}
            {roomBeside && boardStatus}
            {view === 'summary' && (
              <SummaryPanel
                game={game}
                review={review}
                normal={normal}
                changes={changes}
                times={times}
                names={names}
                depth={scan.depth}
                slipped={slipped}
                onPick={open}
              />
            )}

            {view === 'moves' && (
              <>
                {move && playOut.active ? (
                  <PlayDetails playOut={playOut} gameWin={fromGame ? move.winAfter : null} />
                ) : walk.active ? (
                  <LineMoves walk={walk} />
                ) : (
                  move &&
                  comment && (
                    <MoveNote
                      move={move}
                      comment={comment}
                      time={times[move.ply] ?? null}
                      name={names[move.color]}
                      motifs={motifsByPly.get(move.ply)}
                      shown={shown}
                      onShow={setShown}
                      onPlay={() => playLine(playLines[0]!)}
                      onTry={() => tryMove(move)}
                      was={changes.find((c) => c.ply === move.ply)?.was}
                    />
                  )
                )}
                {!roomBeside && tools}
                <MoveList review={review} at={at} onPick={go} />
                <p className="row small">
                  <a href={hrefFor('analysis', { game: game.id, ply: String(at) })}>
                    Analyze this position
                  </a>
                  <a href={hrefFor('puzzles', { game: game.id })}>Practice your mistakes</a>
                </p>
              </>
            )}

            {view === 'learn' && (
              <>
                {playOut.active ? (
                  <PlayDetails playOut={playOut} gameWin={null} />
                ) : (
                  <LearnDetails
                    learn={learn}
                    walk={walk}
                    onPlay={() => playLine(playLines[0]!)}
                    errors={errors}
                    comment={comment}
                    shown={shown}
                    onShow={setShown}
                    onReview={open}
                  />
                )}
                {!roomBeside && tools}
              </>
            )}
          </>
        }
      />
    </section>
  );
}
