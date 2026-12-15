import { Chess } from 'chess.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Puzzle } from '@movetrace/core';
import { Board } from '../components/Board';
import { db } from '../db';
import { isCorrect, loadPuzzleQueue, recordAttempt, type PuzzleOrder } from '../puzzles';

type Status = 'solving' | 'checking' | 'solved' | 'failed';

const KIND_LABEL = {
  blunder: 'You blundered here',
  mistake: 'You made a mistake here',
  missed_win: 'You missed a win here',
};

export function PuzzlesPage() {
  const [order, setOrder] = useState<PuzzleOrder>('shuffled');
  const [queue, setQueue] = useState<Puzzle[] | null>(null);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<Status>('solving');
  const [played, setPlayed] = useState<string | null>(null);
  const [gameUrl, setGameUrl] = useState<string | null>(null);
  const started = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void loadPuzzleQueue(order).then((q) => {
      if (cancelled) return;
      setQueue(q);
      setIndex(0);
      setStatus('solving');
      setPlayed(null);
      started.current = Date.now();
    });
    return () => {
      cancelled = true;
    };
  }, [order]);

  const puzzle = queue?.[index];

  /**
   * What the board shows: the puzzle position, or after a correct answer the position
   * after that move. After a wrong answer we go back to the start position and draw the
   * best move as an arrow.
   */
  function boardFen(p: Puzzle): string {
    if ((status !== 'solved' && status !== 'checking') || !played) return p.fen;
    const chess = new Chess(p.fen);
    chess.move({ from: played.slice(0, 2), to: played.slice(2, 4), promotion: played[4] });
    return chess.fen();
  }

  useEffect(() => {
    if (!puzzle) return;
    void db.games.get(puzzle.gameId).then((g) => setGameUrl(g?.url ?? null));
  }, [puzzle]);

  const onMove = useCallback(
    async (uci: string) => {
      if (!puzzle || status !== 'solving') return;
      setPlayed(uci);
      setStatus('checking');
      const ok = await isCorrect(puzzle, uci);
      await recordAttempt(puzzle, ok, Math.round((Date.now() - started.current) / 1000));
      setStatus(ok ? 'solved' : 'failed');
    },
    [puzzle, status],
  );

  function next() {
    setIndex((i) => i + 1);
    setStatus('solving');
    setPlayed(null);
    started.current = Date.now();
  }

  if (!queue) return <p className="muted">Loading puzzles...</p>;

  return (
    <section>
      <h1>Puzzles</h1>
      <div className="row">
        <label>
          Order
          <select value={order} onChange={(e) => setOrder(e.target.value as PuzzleOrder)}>
            <option value="shuffled">Shuffled</option>
            <option value="grouped">Grouped by game</option>
          </select>
        </label>
        <span className="muted">
          {queue.length ? `Puzzle ${Math.min(index + 1, queue.length)} of ${queue.length}` : ''}
        </span>
      </div>

      {!puzzle ? (
        <div className="card">
          <p>No puzzles due right now.</p>
          <p className="muted">
            Puzzles come from mistakes in your analyzed games. Solved puzzles come back after 1 day,
            3 days, then longer, and retire after 4 solves in a row.
          </p>
        </div>
      ) : (
        <div className="puzzle" data-testid="puzzle" data-fen={puzzle.fen}>
          <Board
            key={puzzle.id}
            fen={boardFen(puzzle)}
            orientation={puzzle.fen.split(' ')[1] === 'b' ? 'black' : 'white'}
            onMove={status === 'solving' ? onMove : undefined}
            arrow={status === 'failed' ? puzzle.solutionUci : null}
            lastMove={status === 'solved' || status === 'checking' ? played : null}
          />
          <div className="puzzle-side">
            <p className={`kind-${puzzle.kind}`}>{KIND_LABEL[puzzle.kind]}.</p>
            <p>Find the best move for {puzzle.fen.split(' ')[1] === 'b' ? 'Black' : 'White'}.</p>
            {status === 'checking' && <p className="muted">Checking your move...</p>}
            {status === 'solved' && <p className="result-win">Correct.</p>}
            {status === 'failed' && (
              <p className="result-loss">Not quite. The arrow shows the best move.</p>
            )}
            {(status === 'solved' || status === 'failed') && (
              <button type="button" onClick={next}>
                Next puzzle
              </button>
            )}
            {gameUrl && (
              <p>
                <a href={gameUrl} target="_blank" rel="noreferrer">
                  Open the game on Chess.com
                </a>
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
