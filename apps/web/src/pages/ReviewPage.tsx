import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import {
  aboutOpponent,
  ERROR_LABELS,
  explainMistake,
  lineToSan,
  MOTIF_LABEL,
  MOVE_LABEL_TEXT,
  MOVE_LABELS,
  pliesFromPgn,
  reviewGame,
  type GameReview,
  type MoveLabel,
  type ReviewedMove,
} from '@movetrace/core';
import { Board } from '../components/Board';
import { EngineView } from '../components/EngineView';
import { db } from '../db';
import { ENGINE_NAME } from '../engine/engine';
import { hrefFor } from '../nav';

/** Score-sheet marks next to a move, the way annotated games show them. */
const MARK: Record<MoveLabel, string> = {
  best: '',
  good: '',
  forced: '',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
  missed_win: '?',
};

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * Whole-game review (decision D-051): both players' moves labeled, accuracy and counts,
 * an eval graph to jump around in, key moments, and a board with the live engine.
 * Everything except the live engine comes from the stored analysis, so it opens at once.
 */
export function ReviewPage({ gameId, initialPly }: { gameId: string; initialPly: number | null }) {
  const data = useLiveQuery(async () => {
    const [game, analysis, mistakes] = await Promise.all([
      db.games.get(gameId),
      db.analyses.get(gameId),
      db.mistakes.where('gameId').equals(gameId).toArray(),
    ]);
    return { game, analysis, mistakes };
  }, [gameId]);

  const review = useMemo(() => {
    if (!data?.game || !data.analysis) return null;
    try {
      return reviewGame(pliesFromPgn(data.game.pgn), data.analysis.positions);
    } catch (err) {
      console.error(err);
      return null;
    }
  }, [data]);

  if (!data) return <p className="muted">Loading...</p>;
  if (!data.game)
    return (
      <section>
        <h1>Game review</h1>
        <p>This game isn&apos;t in this browser. Import it first.</p>
        <a href={hrefFor('games')}>Back to games</a>
      </section>
    );
  if (!review)
    return (
      <section>
        <h1>Game review</h1>
        <p>This game hasn&apos;t been analyzed yet. Analyze it on the Games page first.</p>
        <a href={hrefFor('games')}>Back to games</a>
      </section>
    );

  const g = data.game;
  const names = {
    white: g.color === 'white' ? g.account : g.opponent,
    black: g.color === 'black' ? g.account : g.opponent,
  };
  const motifsByPly = new Map(data.mistakes.map((m) => [m.ply, m.motifs]));

  return (
    <Review
      review={review}
      names={names}
      you={g.color}
      depth={data.analysis!.depth}
      url={g.url}
      result={g.result}
      motifsByPly={motifsByPly}
      initialPly={initialPly}
      gameId={g.id}
    />
  );
}

function Review({
  review,
  names,
  you,
  depth,
  url,
  result,
  motifsByPly,
  initialPly,
  gameId,
}: {
  review: GameReview;
  names: { white: string; black: string };
  you: 'white' | 'black';
  depth: number;
  url: string;
  result: string;
  motifsByPly: Map<number, string[]>;
  initialPly: number | null;
  gameId: string;
}) {
  const last = review.moves.length - 1;
  /** -1 is the starting position; otherwise the position after move `at`. */
  const [at, setAt] = useState(() =>
    initialPly !== null ? Math.min(last, Math.max(-1, initialPly)) : -1,
  );
  const move = at >= 0 ? review.moves[at]! : null;
  const fen = move ? move.fenAfter : (review.moves[0]?.fenBefore ?? START_FEN);
  const isError = !!move && ERROR_LABELS.includes(move.label);

  function onKey(ev: KeyboardEvent) {
    if (ev.key === 'ArrowRight') setAt((i) => Math.min(last, i + 1));
    else if (ev.key === 'ArrowLeft') setAt((i) => Math.max(-1, i - 1));
    else if (ev.key === 'Home') setAt(-1);
    else if (ev.key === 'End') setAt(last);
    else return;
    ev.preventDefault();
  }

  return (
    <section className="review" data-testid="review">
      <h1>Game review</h1>
      <p>
        <strong>{names.white}</strong> (White) against <strong>{names.black}</strong> (Black) ·{' '}
        <span className={`result-${result}`}>
          You {result === 'draw' ? 'drew' : result === 'win' ? 'won' : 'lost'}
        </span>{' '}
        ·{' '}
        <a href={url} target="_blank" rel="noreferrer">
          Open on Chess.com
        </a>
      </p>

      <Summary review={review} names={names} you={you} />

      <EvalGraph review={review} at={at} onPick={setAt} />

      {review.keyMoments.length > 0 && (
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
                  onClick={() => setAt(ply)}
                >
                  {m.moveLabel} {m.san}{' '}
                  <span className={`lbl-${m.label}`}>{MOVE_LABEL_TEXT[m.label]}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div
        className="review-main"
        tabIndex={0}
        onKeyDown={onKey}
        aria-label="Game replay. Use the arrow keys to step through the moves."
      >
        <div>
          <EngineView fen={fen} orientation={you}>
            <Board
              fen={fen}
              orientation={you}
              lastMove={move?.uci ?? null}
              arrows={
                isError && move?.bestUci ? [{ uci: move.bestUci, brush: 'green' as const }] : []
              }
              label={move ? `After ${move.moveLabel} ${move.san}` : 'Starting position'}
            />
          </EngineView>
          <div className="row replay-controls">
            <button
              type="button"
              className="secondary"
              onClick={() => setAt(-1)}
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
              onClick={() => setAt(last)}
              disabled={at >= last}
              aria-label="Last move"
            >
              ⏭
            </button>
          </div>
        </div>

        <div className="review-side">
          <MoveNote
            move={move}
            names={names}
            you={you}
            motifs={move ? motifsByPly.get(move.ply) : undefined}
          />
          <MoveList review={review} at={at} onPick={setAt} />
          <p className="muted small">
            Labels and accuracy come from {ENGINE_NAME} at depth {depth}, run in your browser.
            Chess.com uses another engine and formula, so its numbers will differ.
          </p>
          <p className="row">
            <a href={hrefFor('mistakes', { game: gameId })}>Your mistakes from this game</a>
            <a href={hrefFor('puzzles', { game: gameId })}>Practice them</a>
          </p>
        </div>
      </div>
    </section>
  );
}

/** Accuracy and how many moves got each label, side by side. */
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
    <div className="table-scroll">
      <table className="table review-summary" data-testid="review-summary">
        <thead>
          <tr>
            <th scope="col"></th>
            <th scope="col">{label('white')}</th>
            <th scope="col">{label('black')}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Accuracy</th>
            <td>
              <strong>{review.white.accuracy ?? 'n/a'}%</strong>
            </td>
            <td>
              <strong>{review.black.accuracy ?? 'n/a'}%</strong>
            </td>
          </tr>
          {MOVE_LABELS.map((l) => (
            <tr key={l}>
              <th scope="row" className={`lbl-${l}`}>
                {MOVE_LABEL_TEXT[l]}
              </th>
              <td>{review.white.counts[l]}</td>
              <td>{review.black.counts[l]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const W = 600;
const H = 120;

/**
 * White's winning chance over the whole game. The light area is White's share, like the
 * eval bar. Errors are dots in their label's color. Click anywhere to jump to that move.
 */
function EvalGraph({
  review,
  at,
  onPick,
}: {
  review: GameReview;
  at: number;
  onPick: (ply: number) => void;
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

  const errors = review.moves.filter((m) => ERROR_LABELS.includes(m.label));
  return (
    <figure className="eval-graph">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        onClick={click}
        role="img"
        aria-label={`White's winning chance over ${n} moves. ${errors.length} errors marked.`}
        data-testid="eval-graph"
      >
        <rect x={0} y={0} width={W} height={H} className="eval-graph-black" />
        <polygon points={area} className="eval-graph-white" />
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="eval-graph-mid" />
        {at >= 0 && <line x1={x(at + 1)} x2={x(at + 1)} y1={0} y2={H} className="eval-graph-now" />}
        {errors.map((m) => (
          <circle
            key={m.ply}
            cx={x(m.ply + 1)}
            cy={y(m.whiteWinAfter)}
            r={4}
            className={`dot-${m.label}`}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <figcaption className="muted small">
        White&apos;s winning chance, move by move. Click to jump to a move.
      </figcaption>
    </figure>
  );
}

/** What happened on the current move, with the Phase 2 explanation for errors. */
function MoveNote({
  move,
  names,
  you,
  motifs,
}: {
  move: ReviewedMove | null;
  names: { white: string; black: string };
  you: 'white' | 'black';
  motifs: string[] | undefined;
}) {
  if (!move)
    return (
      <div className="move-note" data-testid="move-note">
        <p>Starting position. Use ▶ or the arrow keys, or click the graph or a key moment.</p>
      </div>
    );
  const error = ERROR_LABELS.includes(move.label);
  const bestSan = move.bestUci ? lineToSan(move.fenBefore, [move.bestUci]) : null;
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
    sentences =
      move.color === you
        ? e.sentences
        : e.sentences.map((s) => aboutOpponent(s, names[move.color]));
  }
  return (
    <div className="move-note" data-testid="move-note" aria-live="polite">
      <p>
        <strong>
          {move.moveLabel} {move.san}
        </strong>{' '}
        by {names[move.color]}:{' '}
        <strong className={`lbl-${move.label}`}>{MOVE_LABEL_TEXT[move.label]}</strong>
        {motifs?.map((x) => (
          <span key={x} className="badge">
            {MOTIF_LABEL[x as keyof typeof MOTIF_LABEL]}
          </span>
        ))}
      </p>
      {move.label === 'good' && bestSan && (
        <p className="small">Close to the engine&apos;s choice. Best was {bestSan}.</p>
      )}
      {error && (
        <>
          <ul className="why">
            {sentences.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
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
          <span className="muted">{Math.floor(r[0]!.ply / 2) + 1}.</span>
          {r[0]!.color === 'black' && <span className="muted">...</span>}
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
              {MARK[m.label]}
            </button>
          ))}
        </li>
      ))}
    </ol>
  );
}
