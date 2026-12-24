import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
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
  type ReviewedMove,
  firstMoverOf,
  moverOf,
} from '@movetrace/core';
import { Board } from '../components/Board';
import { BoardStage } from '../components/BoardStage';
import { EvalBar } from '../components/EvalBar';
import { DeepScanCard } from '../components/review/DeepScanCard';
import { EvalGraph, MARKED } from '../components/review/EvalGraph';
import { BADGE_FILL, ICON } from '../components/review/labels';
import { LinePanel } from '../components/LinePanel';
import { useLineWalk } from '../components/useLineWalk';
import { lineHere, type WalkLine } from '../line-walk';
import { PlayPanel } from '../components/PlayPanel';
import { usePlayOut } from '../components/usePlayOut';
import { LearnPanel } from '../components/review/LearnPanel';
import { MoveList } from '../components/review/MoveList';
import { errorArrows, errorLines, MoveNote, type ShownLine } from '../components/review/MoveNote';
import { KeyMoments, Summary } from '../components/review/Summary';
import { useLearn } from '../components/review/useLearn';
import '../components/review/review.css';
import { db, type DeepScan, type GameReviewAnalysis } from '../db';
import { ENGINE_NAME } from '../engine/engine';
import { useGameReview } from '../engine/review';
import { hrefFor } from '../nav';
import { play } from '../puzzles';
import { loadOpeningNames, withoutEco, type OpeningNames } from '../opening-names';
import { reportError } from '../errors';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * Game review (decisions D-051 and D-052). Like Chess.com's Game Review: the whole game is
 * analyzed first (with a progress bar), then a summary opens, and from there you walk
 * through the moves with a coach panel. No engine runs while you step, so it never waits.
 */
export function ReviewPage({ gameId, initialPly }: { gameId: string; initialPly: number | null }) {
  const [attempt, setAttempt] = useState(0);
  return (
    <ReviewLoader
      key={attempt}
      gameId={gameId}
      initialPly={initialPly}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
}

function ReviewLoader({
  gameId,
  initialPly,
  onRetry,
}: {
  gameId: string;
  initialPly: number | null;
  onRetry: () => void;
}) {
  const state = useGameReview(gameId);
  if (state.status === 'loading') return <p className="muted">Loading...</p>;
  if (state.status === 'missing')
    return (
      <section>
        <h1>Game review</h1>
        <p>This game isn&apos;t in this browser. Import it first.</p>
        <a href={hrefFor('games')}>Back to games</a>
      </section>
    );
  if (state.status === 'failed')
    return (
      <section>
        <h1>Game review</h1>
        <p className="error" role="alert">
          Stockfish stopped before the review was done: {state.message}
        </p>
        <p className="muted">
          The positions already analyzed are kept. Trying again only analyzes the rest.
        </p>
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      </section>
    );
  if (state.status === 'analyzing') {
    const { done, total, restarts } = state.progress;
    return (
      <section className="page-column review-loading" data-testid="review-progress">
        <h1>Game review</h1>
        <div className="card">
          <h2>Reviewing the game</h2>
          <progress value={done} max={total} aria-label="Review progress" />
          <p>
            {done} of {total} positions. Stockfish looks at every move and the best two replies, so
            it can tell great moves from good ones. This happens once; next time the review opens at
            once.
          </p>
          {restarts > 0 && (
            <p className="muted small" role="status" data-testid="review-restarts">
              An engine stopped answering and was restarted
              {restarts > 1 ? ` (${restarts} times)` : ''}. The review goes on.
            </p>
          )}
        </div>
      </section>
    );
  }
  return <Review game={state.game} analysis={state.analysis} initialPly={initialPly} />;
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

type View = 'summary' | 'moves' | 'learn';

function Review({
  game,
  analysis,
  initialPly,
}: {
  game: Game;
  analysis: GameReviewAnalysis;
  initialPly: number | null;
}) {
  const openings = useOpeningNames();
  // A scan that finishes while the page is open shows up here, but the review only changes
  // when you ask for it: you may be in the middle of a question (D-371).
  const saved = useLiveQuery(() => db.gameReviews.get(game.id), [game.id]);
  const deep = saved?.deep ?? analysis.deep;
  const [showDeep, setShowDeep] = useState(!!analysis.deep);
  const [ply, setPly] = useState(initialPly);
  if (!openings) return <p className="muted">Loading...</p>;
  return (
    <ReviewReport
      key={showDeep ? 'deep' : 'normal'}
      game={game}
      analysis={analysis}
      deep={deep}
      deepIsNew={!analysis.deep}
      showDeep={showDeep && !!deep}
      onShowDeep={(on) => {
        setPly(null);
        setShowDeep(on);
      }}
      initialPly={ply}
      openings={openings}
    />
  );
}

function ReviewReport({
  game,
  analysis,
  deep,
  deepIsNew,
  showDeep,
  onShowDeep,
  initialPly,
  openings,
}: {
  game: Game;
  analysis: GameReviewAnalysis;
  deep: DeepScan | undefined;
  /** It finished while this page was open. */
  deepIsNew: boolean;
  /** The review is built from the deep scan instead of the normal one. */
  showDeep: boolean;
  onShowDeep: (on: boolean) => void;
  initialPly: number | null;
  openings: OpeningNames;
}) {
  const you = game.color;
  const them: Color = you === 'white' ? 'black' : 'white';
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
  const yourErrors = useMemo(
    () => review.moves.filter((m) => m.color === you && ERROR_LABELS.includes(m.label)),
    [review, you],
  );
  const learn = useLearn(yourErrors);
  const playOut = usePlayOut();
  /** Playing an engine line on the board yourself (D-380). */
  const walk = useLineWalk<ReviewLine>();

  const last = review.moves.length - 1;
  const [view, setView] = useState<View>(initialPly === null || last < 0 ? 'summary' : 'moves');
  /** -1 is the starting position; otherwise the position after move `at`. */
  const [at, setAt] = useState(() =>
    initialPly !== null ? Math.min(last, Math.max(-1, initialPly)) : -1,
  );
  /** A move of an engine line on the board instead of the game's position (D-095). */
  const [shown, setShown] = useState<ShownLine | null>(null);
  const [orientation, setOrientation] = useState<Color>(you);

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
    setAt(Math.min(last, Math.max(-1, ply)));
  }
  function open(ply: number) {
    go(ply);
    setView('moves');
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
  function startLearning() {
    clear();
    if (!learn.move) learn.restart();
    setView('learn');
  }

  // The summary shows the starting position, like the first page of a report.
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
    const startFen = review.moves[0]?.fenBefore ?? START_FEN;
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
    return {
      fen: startFen,
      lastMove: null,
      arrows: [],
      badge: null,
      label: 'Starting position',
    };
  }, [
    step,
    nextStep,
    view,
    move,
    review,
    learn.status,
    learn.tried,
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
    ? 0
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
    const upTo = view === 'moves' ? at : view === 'learn' && move ? move.ply - 1 : -1;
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

  return (
    <section className="review-page" data-testid="review">
      <BoardStage
        onKeyDown={onKey}
        label={`Game replay at move ${at + 1}. Use the arrow keys to step through the moves.`}
        top={strip(top)}
        bottom={strip(top === 'white' ? 'black' : 'white')}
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
              badge={board.badge}
              hint={asking && learn.hint ? (move?.bestUci?.slice(0, 2) ?? null) : null}
              onMove={
                playOut.onMove ??
                (asking && learn.status !== 'checking'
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
        panelLabel="Game review"
        panel={
          <>
            <div className="stage-panel-head">
              {view !== 'summary' && (
                <button
                  type="button"
                  className="secondary small-button"
                  onClick={() => {
                    clear();
                    setView('summary');
                  }}
                >
                  ← Summary
                </button>
              )}
              <h1>{view === 'learn' ? 'Your mistakes' : 'Game review'}</h1>
              <button
                type="button"
                className="secondary small-button flip-button"
                aria-label="Flip board"
                title="Flip board"
                onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
              >
                Flip
              </button>
            </div>

            {/* On the summary the card says it. Here you may be in the middle of something. */}
            {deep && !showDeep && deepIsNew && view !== 'summary' && (
              <p className="small deep-ready" role="status">
                The deep scan is ready.{' '}
                <button
                  type="button"
                  className="secondary small-button"
                  onClick={() => onShowDeep(true)}
                >
                  Show it
                </button>
              </p>
            )}

            {view === 'summary' && (
              <>
                <p className="small review-header">
                  <span className={`result-${game.result}`}>
                    You {game.result === 'draw' ? 'drew' : game.result === 'win' ? 'won' : 'lost'}
                  </span>
                  {opening && <> · {opening}</>} ·{' '}
                  <a href={game.url} target="_blank" rel="noreferrer">
                    Open on Chess.com
                  </a>
                </p>
                <Story
                  lines={reviewStory(review, {
                    you,
                    names,
                    result: game.result,
                    termination: terminationOf(game.pgn),
                  })}
                />
                {yourErrors.length > 0 && (
                  <button
                    type="button"
                    className="big-button"
                    onClick={startLearning}
                    data-testid="start-learn"
                  >
                    Learn from your {yourErrors.length}{' '}
                    {yourErrors.length === 1 ? 'mistake' : 'mistakes'}
                  </button>
                )}
                <button
                  type="button"
                  className={yourErrors.length ? 'secondary big-secondary' : 'big-button'}
                  onClick={() => open(-1)}
                  disabled={last < 0}
                  data-testid="start-review"
                >
                  Walk through the game
                </button>
                <DeepScanCard
                  game={game}
                  ready={!!deep}
                  showing={showDeep}
                  onShow={onShowDeep}
                  normal={normal}
                  review={review}
                  changes={changes}
                  you={you}
                  onPick={open}
                />
                <Summary review={review} times={times} names={names} you={you} onPick={open} />
                <p className="row small">
                  <a href={hrefFor('analysis', { game: game.id })}>Free analysis board</a>
                </p>
                <p className="muted small">
                  Reviewed by {ENGINE_NAME} at depth {scan.depth} in your browser. Percentages are
                  chances to win. Chess.com uses another engine and formula, so its labels and
                  accuracy will differ.
                </p>
              </>
            )}

            {view === 'moves' && (
              <>
                <div className="review-buttons">
                  <Controls at={at} last={last} go={go} />
                  <button
                    type="button"
                    onClick={() => nextKey && go(nextKey.ply)}
                    disabled={!nextKey}
                    title="The next error, great move, or end of the known opening"
                    data-testid="next-key"
                  >
                    Next key move →
                  </button>
                </div>
                {move && playOut.active ? (
                  <PlayPanel
                    playOut={playOut}
                    playedSan={`${move.moveLabel} ${move.san}`}
                    gameWin={move.winAfter}
                    mine={move.color === you}
                    onStop={playOut.stop}
                  />
                ) : walk.active ? (
                  <LinePanel walk={walk} back="Back to the game" />
                ) : move && comment ? (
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
                ) : (
                  <div className="move-note" data-testid="move-note">
                    <p>
                      <strong>Starting position.</strong> Step with the arrow keys, play the moves
                      on the board, or go straight from one key move to the next.
                    </p>
                  </div>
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
              <LearnPanel
                learn={{
                  ...learn,
                  next: () => {
                    clear();
                    learn.next();
                  },
                }}
                walk={walk}
                onPlay={() => playLine(playLines[0]!)}
                errors={yourErrors}
                comment={comment}
                gameId={game.id}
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

/** The game in a few sentences (D-092). */
function Story({ lines }: { lines: string[] }) {
  return (
    <ul className="review-story" data-testid="review-story">
      {lines.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ul>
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

function Controls({ at, last, go }: { at: number; last: number; go: (ply: number) => void }) {
  const button = (text: string, label: string, to: number, disabled: boolean): ReactNode => (
    <button
      type="button"
      className="secondary"
      onClick={() => go(to)}
      disabled={disabled}
      aria-label={label}
    >
      {text}
    </button>
  );
  return (
    <div className="replay-controls review-controls">
      {button('⏮', 'First position', -1, at === -1)}
      {button('◀', 'Previous move', at - 1, at === -1)}
      {button('▶', 'Next move', at + 1, at >= last)}
      {button('⏭', 'Last move', last, at >= last)}
    </div>
  );
}
