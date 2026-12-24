import { useEffect, useState } from 'react';
import { explainMistake, type MoveStep } from '@movetrace/core';
import { db, type StoredMistake } from '../db';
import { ensureLines, hasLines } from '../explain';
import { hrefFor } from '../nav';
import { reportError } from '../errors';
import { PlayLineButton } from './LinePanel';

/** A position to put on the puzzle's board: after this move of a line. */
export interface ShownMove {
  id: string;
  fen: string;
  uci: string;
  /** The line it belongs to and its place in it, to play on from here (D-380). */
  steps: MoveStep[];
  index: number;
}

/**
 * After a puzzle: why the game move was wrong and what the better one does (D-084), in the
 * same words as the Mistakes page. Every move of both lines is a button that shows its
 * position on the puzzle's own board, so there is no second board to look at.
 */
export function PuzzleExplanation({
  puzzleId,
  shown,
  onShow,
  onPlay,
}: {
  puzzleId: string;
  shown: ShownMove | null;
  onShow: (move: ShownMove | null) => void;
  /** Play these moves on the board yourself. */
  onPlay: (steps: MoveStep[]) => void;
}) {
  const [mistake, setMistake] = useState<StoredMistake | null>(null);
  const [loading, setLoading] = useState(true);

  // The parent gives each puzzle its own key, so this starts fresh for a new one.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const m = await db.mistakes.get(puzzleId);
      if (cancelled || !m) return;
      setMistake(m);
      // Mistakes from before the lines were kept, or from another device: ask Stockfish once.
      if (!hasLines(m)) {
        const full = await ensureLines(m);
        if (!cancelled) setMistake(full);
      }
    })()
      .catch((err: unknown) => reportError(err, 'Puzzle explanation'))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [puzzleId]);

  if (!mistake) return null;
  const e = explainMistake(mistake);
  const better = e.bestLine?.steps ?? (e.best ? [e.best] : []);
  const game = e.played ? [e.played, ...(e.refutation?.steps ?? [])] : [];

  return (
    <div className="explanation puzzle-explanation" data-testid="puzzle-explanation">
      <h2>Why</h2>
      <ul className="why">
        {/* Without the engine lines yet, the first sentence is all we can say for sure. */}
        {(hasLines(mistake) || !loading ? e.sentences : e.sentences.slice(0, 1)).map((s) => (
          <li key={s}>{s}</li>
        ))}
        {e.patterns.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      <Line title="The better line" name="best" steps={better} shown={shown} onShow={onShow} />
      {better.length > 0 && <PlayLineButton onClick={() => onPlay(better)} />}
      <Line title="In the game" name="game" steps={game} shown={shown} onShow={onShow} />
      {loading && !hasLines(mistake) && (
        <p className="muted small">Asking Stockfish for the lines...</p>
      )}
      <p className="row small">
        {shown && (
          <button type="button" className="secondary small-button" onClick={() => onShow(null)}>
            Back to the puzzle
          </button>
        )}
        <a href={hrefFor('review', { game: mistake.gameId, ply: String(mistake.ply) })}>
          Review the whole game
        </a>
      </p>
    </div>
  );
}

/** One line of moves. Every move is a button that puts its position on the board. */
export function Line({
  title,
  name,
  steps,
  shown,
  onShow,
}: {
  title: string;
  name: 'best' | 'game';
  steps: MoveStep[];
  shown: ShownMove | null;
  onShow: (move: ShownMove) => void;
}) {
  if (!steps.length) return null;
  return (
    <>
      <p className="small line-title">{title}</p>
      <ol className="move-list" aria-label={`${title}. Choose a move to see it on the board.`}>
        {steps.map((s, i) => {
          const id = `${name}-${i}`;
          const current = shown?.id === id;
          return (
            <li key={id}>
              <button
                type="button"
                className={`move ${current ? 'current' : ''} ${i === 0 ? (name === 'best' ? 'move-good' : 'move-bad') : ''}`}
                aria-current={current ? 'step' : undefined}
                onClick={() => onShow({ id, fen: s.fen, uci: s.uci, steps, index: i })}
              >
                {(i === 0 || s.color === 'white') && <span className="muted">{s.label} </span>}
                {s.san}
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}
