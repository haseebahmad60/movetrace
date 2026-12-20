import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import {
  aboutOpponent,
  ERROR_LABELS,
  explainMistake,
  lineSteps,
  lineToSan,
  MOTIF_LABEL,
  MOVE_LABEL_TEXT,
  MOVE_LABELS,
  pliesFromPgn,
  reviewGame,
  type Eval,
  type Game,
  type GameReview,
  type Motif,
  type MoveLabel,
  type ReviewedMove,
} from '@movetrace/core';
import { Board } from '../components/Board';
import { EvalBar } from '../components/EvalBar';
import { db, type GameReviewAnalysis } from '../db';
import { ENGINE_NAME } from '../engine/engine';
import { useGameReview } from '../engine/review';
import { hrefFor } from '../nav';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Score-sheet marks, the way annotated games show them. */
export const MARK: Record<MoveLabel, string> = {
  brilliant: '!!',
  great: '!',
  best: '',
  excellent: '',
  good: '',
  forced: '',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
  missed_win: '?',
};

/** The mark inside each label's round badge. */
const ICON: Record<MoveLabel, string> = {
  brilliant: '!!',
  great: '!',
  best: '★',
  excellent: '✓',
  good: '✓',
  forced: '□',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
  missed_win: '✕',
};

/** What each label means, shown next to the counts so nobody has to guess. */
const MEANING: Record<MoveLabel, string> = {
  brilliant: 'Best move, a piece sacrifice, and clearly better than the next best.',
  great: 'The only good move: the next best lost 20+ points of win chance.',
  best: "Stockfish's first choice.",
  excellent: 'Within 2 points of win chance of the best move.',
  good: 'Within 10 points of the best move.',
  forced: 'The only legal move.',
  inaccuracy: 'Lost 10 to 20 points of win chance.',
  mistake: 'Lost 20 to 30 points.',
  blunder: 'Lost 30 points or more.',
  missed_win: 'Threw away a winning position.',
};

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
      <section className="review-loading" data-testid="review-progress">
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

function Review({
  game,
  analysis,
  initialPly,
}: {
  game: Game;
  analysis: GameReviewAnalysis;
  initialPly: number | null;
}) {
  const review = useMemo(
    () => reviewGame(pliesFromPgn(game.pgn), analysis.positions),
    [game, analysis],
  );
  const mistakes = useLiveQuery(
    () => db.mistakes.where('gameId').equals(game.id).toArray(),
    [game.id],
  );
  const motifsByPly = useMemo(
    () => new Map((mistakes ?? []).map((m) => [m.ply, m.motifs])),
    [mistakes],
  );
  const last = review.moves.length - 1;
  const [view, setView] = useState<'summary' | 'moves'>(
    initialPly === null || last < 0 ? 'summary' : 'moves',
  );
  /** -1 is the starting position; otherwise the position after move `at`. */
  const [at, setAt] = useState(() =>
    initialPly !== null ? Math.min(last, Math.max(-1, initialPly)) : -1,
  );

  const names = {
    white: game.color === 'white' ? game.account : game.opponent,
    black: game.color === 'black' ? game.account : game.opponent,
  };
  const ratings = {
    white: game.color === 'white' ? game.playerRating : game.opponentRating,
    black: game.color === 'black' ? game.playerRating : game.opponentRating,
  };
  const you = game.color;
  const them = you === 'white' ? 'black' : 'white';

  function open(ply: number) {
    setAt(ply);
    setView('moves');
  }

  // The summary shows the starting position, like the first page of a report.
  const shownAt = view === 'summary' ? -1 : at;
  const move = shownAt >= 0 ? review.moves[shownAt]! : null;
  const fen = move ? move.fenAfter : (review.moves[0]?.fenBefore ?? START_FEN);
  const evalNow: Eval | null = analysis.positions[shownAt + 1]?.eval ?? null;
  const strip = (c: 'white' | 'black') => (
    <PlayerStrip
      name={names[c]}
      rating={ratings[c]}
      color={c}
      you={c === you}
      accuracy={review[c].accuracy}
    />
  );

  return (
    <section className="review-page" data-testid="review">
      <Stepper at={at} setAt={setAt} last={last} enabled={view === 'moves'}>
        <div className="review-stage">
          <div className="review-board-col" data-board-column>
            {strip(them)}
            <div className="engine-board bar-left">
              <EvalBar value={evalNow} fen={fen} orientation={you} />
              <Board
                size="large"
                fen={fen}
                orientation={you}
                lastMove={move?.uci ?? null}
                arrows={move && ERROR_LABELS.includes(move.label) ? errorArrows(move) : []}
                label={move ? `After ${move.moveLabel} ${move.san}` : 'Starting position'}
              />
            </div>
            {strip(you)}
          </div>

          <aside className="review-panel" aria-label="Game review">
            <div className="review-panel-head">
              {view === 'moves' && (
                <button
                  type="button"
                  className="secondary small-button"
                  onClick={() => setView('summary')}
                >
                  ← Summary
                </button>
              )}
              <h1>Game review</h1>
            </div>
            <p className="small review-header">
              <span className={`result-${game.result}`}>
                You {game.result === 'draw' ? 'drew' : game.result === 'win' ? 'won' : 'lost'}
              </span>{' '}
              ·{' '}
              <a href={game.url} target="_blank" rel="noreferrer">
                Open on Chess.com
              </a>
            </p>

            {view === 'summary' ? (
              <>
                <Summary review={review} names={names} you={you} />
                <EvalGraph review={review} at={-2} onPick={open} small />
                {review.keyMoments.length > 0 && (
                  <KeyMoments review={review} at={-2} onPick={open} />
                )}
                <button
                  type="button"
                  className="big-button"
                  onClick={() => open(-1)}
                  disabled={last < 0}
                  data-testid="start-review"
                >
                  Start the review
                </button>
                <p className="row small">
                  <a href={hrefFor('analysis', { game: game.id })}>Free analysis board</a>
                </p>
                <p className="muted small">
                  Reviewed by {ENGINE_NAME} at depth {analysis.depth} in your browser, with the best
                  two moves in every position. Chess.com uses another engine and formula, so its
                  labels and accuracy will differ.
                </p>
              </>
            ) : (
              <>
                <MoveNote
                  move={move}
                  names={names}
                  you={you}
                  motifs={move ? motifsByPly.get(move.ply) : undefined}
                />
                <button
                  type="button"
                  className="big-button"
                  onClick={() => setAt((i) => Math.min(last, i + 1))}
                  disabled={at >= last}
                >
                  Next →
                </button>
                <MoveList review={review} at={at} onPick={setAt} />
                <EvalGraph review={review} at={at} onPick={setAt} small />
                <Controls at={at} last={last} setAt={setAt} />
                <p className="row small">
                  <a href={hrefFor('analysis', { game: game.id, ply: String(at) })}>
                    Analyze this position
                  </a>
                  <a href={hrefFor('puzzles', { game: game.id })}>Practice your mistakes</a>
                </p>
              </>
            )}
          </aside>
        </div>
      </Stepper>
    </section>
  );
}

/** Name, rating and accuracy above and below the board. */
function PlayerStrip({
  name,
  rating,
  color,
  you,
  accuracy,
}: {
  name: string;
  rating: number | null;
  color: 'white' | 'black';
  you: boolean;
  accuracy: number | null;
}) {
  return (
    <div className="player-strip">
      <span className={`player-color ${color}`} aria-hidden="true" />
      <strong>{name}</strong>
      {rating !== null && <span className="muted">({rating})</span>}
      {you && <span className="muted small">you</span>}
      {accuracy !== null && (
        <span className="player-accuracy" title="Accuracy in this game">
          {accuracy}%
        </span>
      )}
    </div>
  );
}

type SetAt = (f: (i: number) => number) => void;

/** Arrow keys step through the moves anywhere inside. */
function Stepper({
  at,
  setAt,
  last,
  enabled,
  children,
}: {
  at: number;
  setAt: SetAt;
  last: number;
  enabled: boolean;
  children: ReactNode;
}) {
  function onKey(ev: KeyboardEvent) {
    if (!enabled) return;
    if (ev.key === 'ArrowRight') setAt((i) => Math.min(last, i + 1));
    else if (ev.key === 'ArrowLeft') setAt((i) => Math.max(-1, i - 1));
    else if (ev.key === 'Home') setAt(() => -1);
    else if (ev.key === 'End') setAt(() => last);
    else return;
    ev.preventDefault();
  }
  return (
    <div
      className="review-stepper"
      tabIndex={0}
      onKeyDown={onKey}
      aria-label={`Game replay at move ${at + 1}. Use the arrow keys to step through the moves.`}
    >
      {children}
    </div>
  );
}

export function Controls({ at, last, setAt }: { at: number; last: number; setAt: SetAt }) {
  return (
    <div className="replay-controls big-controls">
      <button
        type="button"
        className="secondary"
        onClick={() => setAt(() => -1)}
        disabled={at === -1}
        aria-label="First position"
      >
        ⏮
      </button>
      <button
        type="button"
        className="secondary"
        onClick={() => setAt((i) => Math.max(-1, i - 1))}
        disabled={at === -1}
        aria-label="Previous move"
      >
        ◀
      </button>
      <button
        type="button"
        className="secondary"
        onClick={() => setAt((i) => Math.min(last, i + 1))}
        disabled={at >= last}
        aria-label="Next move"
      >
        ▶
      </button>
      <button
        type="button"
        className="secondary"
        onClick={() => setAt(() => last)}
        disabled={at >= last}
        aria-label="Last move"
      >
        ⏭
      </button>
    </div>
  );
}

/** A round badge with the label's mark, in the label's color. */
export function LabelIcon({ label }: { label: MoveLabel }) {
  return (
    <span className={`label-icon icon-${label}`} aria-hidden="true">
      {ICON[label]}
    </span>
  );
}

/** Counts per label for both players, with the label's badge between them. */
function Summary({
  review,
  names,
  you,
}: {
  review: GameReview;
  names: { white: string; black: string };
  you: 'white' | 'black';
}) {
  const label = (c: 'white' | 'black') => `${names[c]}${c === you ? ' (you)' : ''}`;
  return (
    <table className="review-counts" data-testid="review-summary">
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">Move type</span>
          </th>
          <th scope="col">{label('white')}</th>
          <th scope="col">
            <span className="sr-only">Mark</span>
          </th>
          <th scope="col">{label('black')}</th>
        </tr>
      </thead>
      <tbody>
        <tr className="accuracy-row">
          <th scope="row">Accuracy</th>
          <td>{review.white.accuracy ?? 'n/a'}%</td>
          <td />
          <td>{review.black.accuracy ?? 'n/a'}%</td>
        </tr>
        {MOVE_LABELS.map((l) => (
          <tr key={l} title={MEANING[l]}>
            <th scope="row">{MOVE_LABEL_TEXT[l]}</th>
            <td className={review.white.counts[l] ? `lbl-${l}` : 'muted'}>
              {review.white.counts[l]}
            </td>
            <td>
              <LabelIcon label={l} />
            </td>
            <td className={review.black.counts[l] ? `lbl-${l}` : 'muted'}>
              {review.black.counts[l]}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function KeyMoments({
  review,
  at,
  onPick,
}: {
  review: GameReview;
  at: number;
  onPick: (ply: number) => void;
}) {
  return (
    <div className="key-moments">
      <h2>Key moments</h2>
      <div className="row">
        {review.keyMoments.map((ply) => {
          const m = review.moves[ply]!;
          return (
            <button
              key={ply}
              type="button"
              className={ply === at ? 'secondary active-moment' : 'secondary'}
              onClick={() => onPick(ply)}
            >
              {m.moveLabel} {m.san}{' '}
              <span className={`lbl-${m.label}`}>{MOVE_LABEL_TEXT[m.label]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const W = 600;
const H = 120;
const MARKED: MoveLabel[] = [...ERROR_LABELS, 'brilliant', 'great'];

/**
 * White's winning chance over the whole game. The light area is White's share, like the
 * eval bar. Errors and great moves are dots in their label's color. Click to jump.
 */
function EvalGraph({
  review,
  at,
  onPick,
  small = false,
}: {
  review: GameReview;
  at: number;
  onPick: (ply: number) => void;
  small?: boolean;
}) {
  const n = review.moves.length;
  const x = (i: number) => (n ? (i / n) * W : 0);
  const y = (whiteWin: number) => H - (whiteWin / 100) * H;
  const wins = [review.startWhiteWin, ...review.moves.map((m) => m.whiteWinAfter)];
  const line = wins.map((w, i) => `${x(i).toFixed(1)},${y(w).toFixed(1)}`).join(' ');
  const area = `0,${H} ${line} ${W},${H}`;

  function click(e: MouseEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left) / box.width) * n);
    onPick(Math.min(n - 1, Math.max(-1, i - 1)));
  }

  const marked = review.moves.filter((m) => MARKED.includes(m.label));
  return (
    <figure className={small ? 'eval-graph small' : 'eval-graph'}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        onClick={click}
        role="img"
        aria-label={`White's winning chance over ${n} moves.`}
        data-testid="eval-graph"
      >
        <rect x={0} y={0} width={W} height={H} className="eval-graph-black" />
        <polygon points={area} className="eval-graph-white" />
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="eval-graph-mid" />
        {at >= -1 && (
          <line x1={x(at + 1)} x2={x(at + 1)} y1={0} y2={H} className="eval-graph-now" />
        )}
        {marked.map((m) => (
          <circle
            key={m.ply}
            cx={x(m.ply + 1)}
            cy={y(m.whiteWinAfter)}
            r={small ? 3 : 4}
            className={`dot-${m.label}`}
          />
        ))}
      </svg>
      {!small && (
        <figcaption className="muted small">
          White&apos;s winning chance, move by move. Click to jump to a move.
        </figcaption>
      )}
    </figure>
  );
}

/** The coach panel: what the current move was, and why, from the engine's lines. */
function MoveNote({
  move,
  names,
  you,
  motifs,
}: {
  move: ReviewedMove | null;
  names: { white: string; black: string };
  you: 'white' | 'black';
  motifs: Motif[] | undefined;
}) {
  if (!move)
    return (
      <div className="move-note" data-testid="move-note">
        <p>
          <strong>Starting position.</strong> Press ▶ or the right arrow key to walk through the
          game. Click the graph or a move to jump.
        </p>
      </div>
    );
  const error = ERROR_LABELS.includes(move.label);
  const bestSan = move.bestUci ? lineToSan(move.fenBefore, [move.bestUci]) : null;
  const who = move.color === you ? 'You' : names[move.color];
  let sentences: string[] = [];
  if (error && move.bestUci) {
    const e = explainMistake({
      fenBefore: move.fenBefore,
      playedUci: move.uci,
      bestUci: move.bestUci,
      winBefore: move.winBefore,
      winAfter: move.winAfter,
      kind: move.label === 'inaccuracy' ? 'mistake' : (move.label as 'mistake'),
      motifs: [],
      clockSeconds: null,
      bestLine: move.bestLine,
      refutationLine: move.replyLine,
    });
    // Facts first, then pattern names (our interpretation of the line, D-065).
    const all = [...e.sentences, ...e.patterns];
    sentences = move.color === you ? all : all.map((s) => aboutOpponent(s, names[move.color]));
  }
  const praise: Partial<Record<MoveLabel, string>> = {
    brilliant: `${who} gave up material for something better, and nothing else kept the advantage.`,
    great: 'The only good move here. Every other move lost a lot of winning chance.',
    best: 'The engine agrees: this was the best move.',
    excellent: `Almost as good as the best move${bestSan ? `, ${bestSan}` : ''}.`,
    good: `A decent move.${bestSan ? ` ${bestSan} was a little better.` : ''}`,
    forced: 'The only legal move.',
  };
  return (
    <div className={`move-note note-${move.label}`} data-testid="move-note" aria-live="polite">
      <p className="move-note-title">
        <LabelIcon label={move.label} />{' '}
        <span className={`lbl-${move.label} move-note-label`}>{MOVE_LABEL_TEXT[move.label]}</span>{' '}
        <strong>
          {move.moveLabel} {move.san}
        </strong>{' '}
        <span className="muted">by {names[move.color]}</span>
        {motifs?.map((x) => (
          <span key={x} className="badge">
            {MOTIF_LABEL[x]}
          </span>
        ))}
      </p>
      {!error && <p>{praise[move.label]}</p>}
      {error && (
        <>
          <ul className="why">
            {sentences.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <ArrowKey move={move} />
          {move.bestLine.length > 0 && (
            <p className="small">
              Better was:{' '}
              <span className="engine-pv">{lineToSan(move.fenBefore, move.bestLine)}</span>
            </p>
          )}
        </>
      )}
    </div>
  );
}

/**
 * The arrows on an error: green for the better move (from the position before it), red
 * for the opponent's best answer to the move played (from the position on the board).
 */
function errorArrows(move: ReviewedMove): { uci: string; brush: 'green' | 'red' }[] {
  return [
    ...(move.bestUci && move.bestUci !== move.uci
      ? [{ uci: move.bestUci, brush: 'green' as const }]
      : []),
    ...(move.replyLine[0] ? [{ uci: move.replyLine[0], brush: 'red' as const }] : []),
  ];
}

/** Says which arrow is which, with the move each one shows. */
function ArrowKey({ move }: { move: ReviewedMove }) {
  const arrows = errorArrows(move);
  if (!arrows.length) return null;
  const afterFen = lineSteps(move.fenBefore, [move.uci])[0]?.fen;
  const san = (fen: string | undefined, uci: string) =>
    (fen && lineSteps(fen, [uci])[0]?.san) ?? uci;
  return (
    <p className="small arrow-key" data-testid="arrow-key">
      {arrows.map((a) => (
        <span key={a.brush} className="arrow-key-item">
          <span className={`arrow-swatch ${a.brush}`} aria-hidden="true" />
          {a.brush === 'green'
            ? `Green arrow: the better move, ${san(move.fenBefore, a.uci)}`
            : `Red arrow: the best answer to ${move.san}, ${san(afterFen, a.uci)}`}
        </span>
      ))}
    </p>
  );
}

/** The whole game as a score sheet, one row per move number. */
function MoveList({
  review,
  at,
  onPick,
}: {
  review: GameReview;
  at: number;
  onPick: (ply: number) => void;
}) {
  const rows: ReviewedMove[][] = [];
  for (const m of review.moves) {
    if (m.color === 'white' || !rows.length) rows.push([m]);
    else rows[rows.length - 1]!.push(m);
  }
  return (
    <ol className="review-moves" aria-label="All moves">
      {rows.map((r) => (
        <li key={r[0]!.ply}>
          <span className="muted move-no">{Math.floor(r[0]!.ply / 2) + 1}.</span>
          {r[0]!.color === 'black' && <span className="move-gap">...</span>}
          {r.map((m) => (
            <button
              key={m.ply}
              type="button"
              className={`move lbl-${m.label} ${m.ply === at ? 'current' : ''}`}
              aria-current={m.ply === at ? 'step' : undefined}
              aria-label={`${m.moveLabel} ${m.san}, ${MOVE_LABEL_TEXT[m.label]}`}
              onClick={() => onPick(m.ply)}
            >
              {m.san}
              {MARKED.includes(m.label) && <LabelIcon label={m.label} />}
            </button>
          ))}
        </li>
      ))}
    </ol>
  );
}
