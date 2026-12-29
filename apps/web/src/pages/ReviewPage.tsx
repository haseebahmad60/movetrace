import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  changedVerdicts,
  clockText,
  commentOnMove,
  ERROR_LABELS,
  moveTimes,
  openingVariation,
  pliesFromPgn,
  reviewGame,
  reviewStory,
  terminationOf,
  type Color,
  type Eval,
  type Game,
  type GameReview,
  type MoveTime,
  type ReviewedMove,
  firstMoverOf,
  moverOf,
} from '@movetrace/core';
import { Board } from '../components/Board';
import { BoardPlaceholder, BoardStage, useRoomBesideBoard } from '../components/BoardStage';
import { EvalBar } from '../components/EvalBar';
import { LineButtons, LineMoves, LineStatus } from '../components/LinePanel';
import { PlayButtons, PlayDetails, PlayStatus } from '../components/PlayPanel';
import { BoardStatus } from '../components/puzzle-parts';
import { DeepScanControl, DeepScanResult } from '../components/review/DeepScan';
import { EvalGraph, MARKED } from '../components/review/EvalGraph';
import { BADGE_FILL, ICON } from '../components/review/labels';
import { LearnButtons, LearnDetails, LearnStatus } from '../components/review/LearnPanel';
import { MoveList } from '../components/review/MoveList';
import {
  errorArrows,
  errorLines,
  MoveNote,
  MoveStatus,
  type ShownLine,
} from '../components/review/MoveNote';
import { KeyMoments, Summary } from '../components/review/Summary';
import { useLearn, type Learn } from '../components/review/useLearn';
import { StepButtons } from '../components/StepButtons';
import { useLineWalk } from '../components/useLineWalk';
import { usePlayOut } from '../components/usePlayOut';
import '../components/review/review.css';
import { db, type DeepScan } from '../db';
import { ENGINE_NAME } from '../engine/engine';
import { useGameReview, type GameReviewAnalysis, type ReviewProgress } from '../engine/review';
import { lineHere, type WalkLine } from '../line-walk';
import { chessComLink } from '../links';
import { go as goTo, hrefFor } from '../nav';
import { play } from '../puzzles';
import { loadOpeningNames, withoutEco, type OpeningNames } from '../opening-names';
import { reportError } from '../errors';
import { slippedGame } from '../slipped-wins';
import { useKept } from '../visits';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Where the review is open. The address says it, so Back goes from the moves to the summary. */
interface Place {
  /** The move to start at: -1 is the starting position. Null is the summary. */
  ply: number | null;
  /** Finding better moves for your own mistakes. */
  learning: boolean;
}

/**
 * Game review (decisions D-051 and D-052). Like Chess.com's Game Review: the whole game is
 * analyzed first, then a summary opens, and from there you walk through the moves. No engine
 * runs while you step, so it never waits.
 */
export function ReviewPage({ gameId, ...place }: { gameId: string } & Place) {
  const [attempt, setAttempt] = useState(0);
  return (
    <ReviewLoader
      key={attempt}
      gameId={gameId}
      place={place}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
}

function ReviewLoader({
  gameId,
  place,
  onRetry,
}: {
  gameId: string;
  place: Place;
  onRetry: () => void;
}) {
  const state = useGameReview(gameId);
  if (state.status === 'loading') return <EmptyReview />;
  if (state.status === 'analyzing')
    return <Reviewing game={state.game} progress={state.progress} />;
  if (state.status === 'ready')
    return <Review game={state.game} analysis={state.analysis} place={place} />;
  return (
    <section className="page-column">
      <h1>Game review</h1>
      {state.status === 'missing' ? (
        <p>This game isn&apos;t in this browser. Import it first.</p>
      ) : state.status === 'empty' ? (
        <p>This game ended before the first move, so there is nothing to review.</p>
      ) : (
        <>
          <p className="error" role="alert">
            Stockfish stopped before the review was done: {state.message}
          </p>
          <p className="muted">
            The positions already analyzed are kept. Trying again only analyzes the rest.
          </p>
          <button type="button" onClick={onRetry}>
            Try again
          </button>
        </>
      )}
      <p>
        <a href={hrefFor('games')}>Back to your games</a>
      </p>
    </section>
  );
}

/** The page with nothing in it yet, so it doesn't jump when the review is there. */
function EmptyReview() {
  return (
    <section className="review-page">
      <BoardStage
        board={<BoardPlaceholder />}
        panelLabel="Game review"
        panel={
          <>
            <h1 className="sr-only">Game review</h1>
            <p className="muted status-wait">Loading...</p>
          </>
        }
      />
    </section>
  );
}

const STEP_TEXT: Record<ReviewProgress['step'], string> = {
  first: '',
  closer: 'A closer look: ',
  seconds: 'Your best moves: ',
};

/** While Stockfish looks at the game: how far it is, and the game going by on the board. */
function Reviewing({ game, progress }: { game: Game; progress: ReviewProgress }) {
  const plies = useMemo(() => pliesFromPgn(game.pgn), [game.pgn]);
  const roomBeside = useRoomBesideBoard();
  const { step, done, total, restarts } = progress;
  // The game goes by once, and then its last position stays.
  const at = plies[(step === 'first' ? Math.min(done, plies.length) : plies.length) - 1];
  const status = (
    <BoardStatus side={game.color} title="Reviewing the game">
      {STEP_TEXT[step]}
      {done} of {total} positions
    </BoardStatus>
  );
  // The names are where they will be, so only their numbers come in later.
  const strip = (you: boolean) => (
    <PlayerStrip
      name={you ? game.account : game.opponent}
      rating={you ? game.playerRating : game.opponentRating}
      color={you === (game.color === 'white') ? 'white' : 'black'}
      you={you}
      accuracy={null}
      clock={null}
    />
  );
  return (
    <section className="review-page" data-testid="review-progress">
      <h1 className="sr-only">Game review</h1>
      <BoardStage
        top={roomBeside ? strip(false) : status}
        bottom={roomBeside && strip(true)}
        board={
          <Board
            size="large"
            moveInput={false}
            draw={false}
            fen={at?.fenAfter ?? plies[0]!.fenBefore}
            lastMove={at?.uci}
            orientation={game.color}
          />
        }
        panelLabel="Game review"
        panel={
          <>
            {roomBeside && status}
            <progress value={done} max={total} aria-label="Review progress" />
            <p className="muted">
              Stockfish looks at every move of your game against {game.opponent}. It does this once:
              the next time, the review opens at once.
            </p>
            {restarts > 0 && (
              <p className="muted small" role="status" data-testid="review-restarts">
                An engine stopped answering and was restarted
                {restarts > 1 ? ` (${restarts} times)` : ''}. The review goes on.
              </p>
            )}
          </>
        }
      />
    </section>
  );
}

/** The opening names, or none if the file can't be loaded: the review works without them. */
function useOpeningNames(): OpeningNames | null {
  const [names, setNames] = useState<OpeningNames | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadOpeningNames()
      .catch((err: unknown): OpeningNames => {
        reportError(err, 'Opening names in the review');
        return {};
      })
      .then((n) => !cancelled && setNames(n));
    return () => {
      cancelled = true;
    };
  }, []);
  return names;
}

/** One of an error's two lines, ready to play. */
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

/** Everything about the game that stays while you go from the summary to the moves and back. */
function Review({
  game,
  analysis,
  place,
}: {
  game: Game;
  analysis: GameReviewAnalysis;
  place: Place;
}) {
  const openings = useOpeningNames();
  // A scan that finishes while the page is open shows up here, but the review only changes
  // when you ask for it: you may be in the middle of a question (D-371).
  const saved = useLiveQuery(() => db.gameReviews.get(game.id), [game.id]);
  const deep = saved?.deep ?? analysis.deep;
  const [showDeep, setShowDeep] = useState(!!analysis.deep);
  if (!openings) return <EmptyReview />;
  return (
    <ReviewReport
      key={showDeep ? 'deep' : 'normal'}
      game={game}
      analysis={analysis}
      deep={deep}
      showDeep={showDeep && !!deep}
      onShowDeep={(on) => {
        setShowDeep(on);
        // The other scan has other key moves, so it starts with its own summary.
        if (place.ply !== null || place.learning) goTo('review', { game: game.id });
      }}
      place={place}
      openings={openings}
    />
  );
}

function ReviewReport({
  game,
  analysis,
  deep,
  showDeep,
  onShowDeep,
  place,
  openings,
}: {
  game: Game;
  analysis: GameReviewAnalysis;
  deep: DeepScan | undefined;
  /** The review is built from the deep scan instead of the normal one. */
  showDeep: boolean;
  onShowDeep: (on: boolean) => void;
  place: Place;
  openings: OpeningNames;
}) {
  const scan = showDeep && deep ? deep : analysis;
  const { review, normal, times } = useMemo(() => {
    const plies = pliesFromPgn(game.pgn);
    const nameOf = (key: string) => {
      const name = openings[key];
      return name && withoutEco(name);
    };
    const normal = reviewGame(plies, analysis.positions, nameOf);
    return {
      review: scan === analysis ? normal : reviewGame(plies, scan.positions, nameOf),
      normal,
      times: moveTimes(plies, game.timeControl),
    };
  }, [game, analysis, scan, openings]);
  const yourErrors = useMemo(
    () => review.moves.filter((m) => m.color === game.color && ERROR_LABELS.includes(m.label)),
    [review, game.color],
  );
  const learn = useLearn(yourErrors);
  const slipped = useLiveQuery(
    async () => !!slippedGame(game, (await db.analyses.get(game.id))?.positions),
    [game],
  );
  const [orientation, setOrientation] = useState<Color>(game.color);
  const tools = (
    <div className="review-tools" data-testid="deep-scan">
      {place.ply === null && !place.learning ? (
        <h1>Game review</h1>
      ) : (
        <>
          <a className="back-link" href={hrefFor('review', { game: game.id })}>
            Summary
          </a>
          <h1 className="sr-only">Game review</h1>
        </>
      )}
      <DeepScanControl game={game} ready={!!deep} showing={showDeep} onShow={onShowDeep} />
      <button
        type="button"
        className="secondary small-button"
        aria-label="Flip board"
        title="Flip board"
        onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
      >
        Flip
      </button>
    </div>
  );
  return (
    <ReviewView
      // Each step in the browser's history is its own view, with its own move on the board.
      key={`${place.ply}:${place.learning}`}
      game={game}
      review={review}
      normal={normal}
      times={times}
      scan={scan}
      place={place}
      learn={learn}
      errors={yourErrors}
      slipped={!!slipped}
      orientation={orientation}
      tools={tools}
    />
  );
}

function ReviewView({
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
  /** Back to the summary, the deep scan, and flipping the board. */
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

  const onChessCom = chessComLink(game);
  const names = {
    white: you === 'white' ? game.account : game.opponent,
    black: you === 'black' ? game.account : game.opponent,
  };
  const ratings = {
    white: you === 'white' ? game.playerRating : game.opponentRating,
    black: you === 'black' ? game.playerRating : game.opponentRating,
  };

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
        fen: m.fenBefore,
        ply: m.ply,
        bestUci: m.bestUci ?? '',
        expectedWin: m.winBefore,
        // Only an error is refused when you play it again.
        ...(ERROR_LABELS.includes(m.label) && { mistakeUci: m.uci }),
      },
      uci,
    );
  }
  function playLine(line: ReviewLine, done = 0, uci?: string) {
    clear();
    walk.begin(line, done, uci);
  }

  const move =
    view === 'learn' ? learn.move : view === 'moves' && at >= 0 ? review.moves[at]! : null;
  const comment = useMemo(
    () => (move ? commentOnMove(review, move.ply, { you, names }, times[move.ply]) : null),
    // names only depend on the game, like review.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [move, review, you, times],
  );
  const lines = useMemo(
    () => (move && ERROR_LABELS.includes(move.label) ? errorLines(move) : null),
    [move],
  );
  // While you play a line, the panel and the eval bar treat it as the line on the board.
  const onLine: ShownLine | null = walk.line ? { line: walk.line.id, index: walk.done - 1 } : shown;
  const playLines = useMemo(
    () => (move && ERROR_LABELS.includes(move.label) ? reviewLines(move) : []),
    [move],
  );
  /** The lines a piece on the board can go on with: the one shown, or both. */
  const playable = playLines.filter((l) => !shown || l.id === shown.line);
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
  const board = useMemo(() => {
    if (playOut.fen && move)
      return {
        fen: playOut.fen,
        lastMove: playOut.lastMove ?? review.moves[move.ply - 1]?.uci ?? null,
        arrows: showError ? [{ uci: move.uci, brush: 'red' as const }] : [],
        badge: null,
        label: `Playing on from before ${move.moveLabel} ${move.san}`,
      };
    if (lineFen)
      return {
        fen: lineFen,
        lastMove: lineMove,
        arrows: lineArrow ? [{ uci: lineArrow, brush: 'green' as const }] : [],
        badge: null,
        label: 'Playing the line',
      };
    if (step)
      return {
        fen: step.fen,
        lastMove: step.uci,
        arrows: nextStep ? [{ uci: nextStep.uci, brush: 'yellow' as const }] : [],
        badge: null,
        label: `After ${step.label} ${step.san}, a move of the engine's line`,
      };
    if (view === 'learn' && move) {
      if (learn.refusedBoard)
        return { ...learn.refusedBoard, arrows: [], label: 'This move is not it' };
      const previous = review.moves[move.ply - 1];
      const tried = ['checking', 'solved'].includes(learn.status) ? learn.tried : null;
      return {
        fen: tried ? play(move.fenBefore, tried).fen() : move.fenBefore,
        lastMove: tried ?? previous?.uci ?? null,
        arrows:
          learn.status === 'shown' && move.bestUci
            ? [{ uci: move.bestUci, brush: 'green' as const }]
            : tried
              ? []
              : [{ uci: move.uci, brush: 'red' as const }],
        badge: null,
        label: `Position before ${move.moveLabel} ${move.san}. Find a better move.`,
      };
    }
    if (move) {
      const fill = BADGE_FILL[move.label];
      return {
        fen: move.fenAfter,
        lastMove: move.uci,
        arrows: ERROR_LABELS.includes(move.label) ? errorArrows(move) : [],
        badge: fill ? { square: move.uci.slice(2, 4), text: ICON[move.label], fill } : null,
        label: `After ${move.moveLabel} ${move.san}`,
      };
    }
    // The summary shows how the game ended: that is what you remember of it.
    const final = view === 'moves' ? undefined : review.moves.at(-1);
    return {
      fen: final?.fenAfter ?? review.moves[0]?.fenBefore ?? START_FEN,
      lastMove: final?.uci ?? null,
      arrows: [],
      badge: null,
      label: final ? 'The end of the game' : 'Starting position',
    };
  }, [
    step,
    nextStep,
    view,
    move,
    review,
    learn.status,
    learn.tried,
    learn.refusedBoard,
    playOut.fen,
    playOut.lastMove,
    showError,
    lineFen,
    lineMove,
    lineArrow,
  ]);

  // An engine line keeps the score it was found with: the better line that of the position
  // before the move, the other one that of the position after it.
  const evalAt = !move
    ? view === 'moves'
      ? 0
      : review.moves.length
    : onLine?.line === 'best' || view === 'learn' || playOut.active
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
    if (here && (fits || !upcoming)) return playLine(here.line, here.done, uci);
    if (!upcoming) return;
    setAt(at + 1);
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

  const status =
    playOut.active && move ? (
      <PlayStatus playOut={playOut} playedSan={played} mine={move.color === you} />
    ) : walk.active ? (
      <LineStatus walk={walk} />
    ) : view === 'learn' ? (
      <LearnStatus learn={learn} errors={errors} />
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
      <LineButtons walk={walk} />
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
          onClick={() => nextKey && go(nextKey.ply)}
          disabled={!nextKey}
          title="The next error, great move, or end of the known opening"
          data-testid="next-key"
        >
          Next key move
        </button>
      </div>
    ) : (
      <div className="review-start">
        {errors.length > 0 && (
          <button
            type="button"
            className="big-button"
            onClick={() => {
              if (!learn.move) learn.restart();
              goTo('review', { game: game.id, learn: '1' });
            }}
            data-testid="start-learn"
          >
            Learn from your {errors.length} {errors.length === 1 ? 'mistake' : 'mistakes'}
          </button>
        )}
        <button
          type="button"
          className={errors.length ? 'secondary big-button' : 'big-button'}
          onClick={() => open(-1)}
          data-testid="start-review"
        >
          Walk through the game
        </button>
      </div>
    );

  return (
    <section className="review-page" data-testid="review" ref={root}>
      <BoardStage
        onKeyDown={onKey}
        label={`Game replay at move ${at + 1}. Use the arrow keys to step through the moves.`}
        top={roomBeside ? strip(top) : status}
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
                playOut.onMove ??
                (asking && learn.status !== 'checking' && !learn.refusedBoard
                  ? (uci) => void learn.answer(uci)
                  : walk.active
                    ? walk.onMove
                    : canFollow
                      ? follow
                      : undefined)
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
            {tools}
            {roomBeside && status}
            {view === 'summary' && (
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
                    onPick={open}
                  />
                )}
                <Summary review={review} times={times} names={names} you={you} onPick={open} />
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
                  Reviewed by {ENGINE_NAME} at depth {scan.depth} in your browser. A deep scan looks
                  further ahead and finds more mistakes. Chess.com uses another engine and formula,
                  so its labels and accuracy will differ.
                </p>
              </>
            )}

            {view === 'moves' && (
              <>
                {move && playOut.active ? (
                  <PlayDetails
                    playOut={playOut}
                    gameWin={move.winAfter}
                    mine={move.color === you}
                  />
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
          </>
        }
      />
    </section>
  );
}

/** Name, rating, clock and accuracy above and below the board. */
function PlayerStrip({
  name,
  rating,
  color,
  you,
  accuracy,
  clock,
}: {
  name: string;
  rating: number | null;
  color: Color;
  you: boolean;
  accuracy: number | null;
  clock: number | null;
}) {
  return (
    <div className="player-strip">
      <span className={`player-color ${color}`} aria-hidden="true" />
      <strong>{name}</strong>
      {rating !== null && <span className="muted">({rating})</span>}
      {you && <span className="muted small player-you">you</span>}
      <span className="player-numbers">
        {clock !== null && (
          <span className="player-clock" title="Time left at this point">
            {clockText(clock)}
          </span>
        )}
        {accuracy !== null && (
          <span className="player-accuracy" title="Accuracy in this game">
            {accuracy}%
          </span>
        )}
      </span>
    </div>
  );
}
