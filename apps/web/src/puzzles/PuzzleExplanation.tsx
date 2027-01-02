import { useEffect, useMemo, useState } from 'react';
import { explainMistake, type MoveStep } from '@movetrace/core';
import { db, type StoredMistake } from '../data/db';
import { ensureLines, hasLines } from './explain';
import { hrefFor } from '../ui/nav';
import { reportError } from '../errors';
import { MistakeLines } from '../board/MoveLine';
import { VERDICT } from '../review/labels';

/** A position to put on the puzzle's board: after this move of a line. */
export interface ShownMove {
  line: 'best' | 'game';
  index: number;
  steps: MoveStep[];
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
  gameUrl,
}: {
  puzzleId: string;
  shown: ShownMove | null;
  onShow: (move: ShownMove | null) => void;
  /** Play these moves on the board yourself. */
  onPlay: (steps: MoveStep[]) => void;
  /** The game on Chess.com. */
  gameUrl: string | null;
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

  // Plays through both lines, which a phone feels. This draws again with every press (D-655).
  const e = useMemo(() => mistake && explainMistake(mistake), [mistake]);
  if (!mistake || !e) return null;
  const better = e.bestLine?.steps ?? (e.best ? [e.best] : []);
  const game = e.played ? [e.played, ...(e.refutation?.steps ?? [])] : [];

  return (
    <div className="explanation puzzle-explanation" data-testid="puzzle-explanation">
      {/* Said only here, after the puzzle: "misses a win" would tell what to look for (D-243). */}
      <h2>
        Why {mistake.playedSan} {VERDICT[mistake.kind]}
      </h2>
      <ul className="why">
        {/* Without the engine lines yet, the first sentence is all we can say for sure. */}
        {(hasLines(mistake) || !loading ? e.sentences : e.sentences.slice(0, 1)).map((s) => (
          <li key={s}>{s}</li>
        ))}
        {e.patterns.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      <MistakeLines
        better={better}
        game={game}
        shown={shown}
        onShow={(line, index) => onShow({ line, index, steps: line === 'best' ? better : game })}
        onPlay={() => onPlay(better)}
      />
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
        {gameUrl && (
          <a href={gameUrl} target="_blank" rel="noreferrer">
            Open it on Chess.com
          </a>
        )}
      </p>
    </div>
  );
}
