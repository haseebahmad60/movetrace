import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  describeFilter,
  isEmptyFilter,
  SESSION_LENGTH,
  SESSIONS,
  summarizeSession,
  type MistakeFilter,
  type Puzzle,
  type SessionId,
  type SessionResult,
} from '@movetrace/core';
import { Board } from '../components/Board';
import { SessionEnd, SessionPicker } from '../components/TrainingSessions';
import { db } from '../db';
import { go } from '../nav';
import {
  isCorrect,
  loadPuzzleQueue,
  nextStep,
  play,
  recordAttempt,
  type LineStep,
  type PuzzleOrder,
} from '../puzzles';
import { flushSync } from '../sync';

/**
 * solving: waiting for the player's move. checking: the engine is judging it.
 * replying: the move was right and the engine is playing the opponent's answer.
 */
type Status = 'solving' | 'checking' | 'replying' | 'solved' | 'failed';

const KIND_LABEL = {
  blunder: 'You blundered here',
  mistake: 'You made a mistake here',
  missed_win: 'You missed a win here',
};

export interface PuzzlesPageProps {
  /** Practice only these mistakes (a weak spot, a tactic, a deja vu pattern, a game). */
  filter?: MistakeFilter;
  onClearFilter?: () => void;
  /** A structured training session: a short set with a summary at the end. */
  session?: SessionId | null;
}

const firstStep = (p: Puzzle): LineStep => ({ fen: p.fen, ply: p.ply, bestUci: p.solutionUci });

const NO_FILTER: MistakeFilter = {};

export function PuzzlesPage({
  filter = NO_FILTER,
  onClearFilter,
  session = null,
}: PuzzlesPageProps) {
  const focus = !isEmptyFilter(filter);
  const sessionDef = SESSIONS.find((s) => s.id === session);
  /** What happened in this session so far, for the summary. */
  const [results, setResults] = useState<SessionResult[]>([]);
  const [ended, setEnded] = useState(false);
  const summary = useMemo(() => summarizeSession(results), [results]);
  const [order, setOrder] = useState<PuzzleOrder>('shuffled');
  const [queue, setQueue] = useState<Puzzle[] | null>(null);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<Status>('solving');
  const [step, setStep] = useState<LineStep | null>(null);
  /** Which move of the line the player is on, counting from 1. */
  const [moveNo, setMoveNo] = useState(1);
  const [played, setPlayed] = useState<string | null>(null);
  /** The last move on the board, to highlight: the player's or the engine's reply. */
  const [lastMove, setLastMove] = useState<string | null>(null);
  const [gameUrl, setGameUrl] = useState<string | null>(null);
  const [xp, setXp] = useState<number | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const started = useRef(0);

  // Leaving the page ends the session: send the results now instead of after the delay.
  useEffect(() => () => flushSync(), []);

  const puzzle = queue?.[index];

  useEffect(() => {
    let cancelled = false;
    const opts = session
      ? {
          limit: session === 'daily' ? undefined : SESSION_LENGTH,
          worstFirst: session === 'blunders',
        }
      : {};
    void loadPuzzleQueue(order, filter, opts).then((q) => {
      if (cancelled) return;
      setResults([]);
      setEnded(false);
      setQueue(q);
      setIndex(0);
      setStatus('solving');
      setStep(q[0] ? firstStep(q[0]) : null);
      setMoveNo(1);
      setPlayed(null);
      setLastMove(null);
      started.current = Date.now();
    });
    return () => {
      cancelled = true;
    };
  }, [order, filter, session]);

  useEffect(() => {
    if (!puzzle) return;
    void db.games.get(puzzle.gameId).then((g) => setGameUrl(g?.url ?? null));
  }, [puzzle]);

  const finish = useCallback(
    async (p: Puzzle, solved: boolean) => {
      const result = await recordAttempt(
        p,
        solved,
        Math.round((Date.now() - started.current) / 1000),
      );
      setXp(result.xp);
      setStatus(solved ? 'solved' : 'failed');
      if (session) {
        const m = await db.mistakes.get(p.id);
        setResults((r) => [
          ...r,
          {
            puzzleId: p.id,
            solved,
            seconds: Math.round((Date.now() - started.current) / 1000),
            kind: p.kind,
            motifs: m?.motifs ?? [],
            phase: m?.phase ?? 'middlegame',
          },
        ]);
      }
    },
    [started, session],
  );

  const onMove = useCallback(
    async (uci: string) => {
      if (!puzzle || !step || status !== 'solving') return;
      setPlayed(uci);
      setLastMove(uci);
      setStatus('checking');
      setEngineError(null);
      let next: Awaited<ReturnType<typeof nextStep>>;
      try {
        if (!(await isCorrect(puzzle, step, uci))) return finish(puzzle, false);
        if (moveNo >= puzzle.moves) return finish(puzzle, true);
        setStatus('replying');
        next = await nextStep(step, uci);
      } catch (err) {
        // The engine broke (it is replaced on the next try). Let the player move again.
        console.error(err);
        setEngineError("The engine couldn't check that move. Try it again.");
        setPlayed(null);
        setLastMove(null);
        setStatus('solving');
        return;
      }
      // No reply possible (the game ended): the line is complete.
      if (!next) return finish(puzzle, true);
      setStep(next.next);
      setMoveNo(moveNo + 1);
      setPlayed(null);
      setLastMove(next.reply);
      setStatus('solving');
    },
    [puzzle, step, status, moveNo, finish],
  );

  // Keyboard: N or Enter for the next puzzle once this one is over (Nielsen heuristic 7).
  useEffect(() => {
    if (status !== 'solved' && status !== 'failed') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'n' || e.key === 'N' || e.key === 'Enter') nextPuzzle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function nextPuzzle() {
    const p = queue?.[index + 1];
    if (session && !p) setEnded(true);
    setIndex(index + 1);
    setStatus('solving');
    setStep(p ? firstStep(p) : null);
    setMoveNo(1);
    setPlayed(null);
    setLastMove(null);
    started.current = Date.now();
  }

  /**
   * What the board shows: the current step, or after a correct (or being checked) move,
   * the position after it. After a wrong move we stay on the step and draw the best move.
   */
  function boardFen(s: LineStep): string {
    if (status === 'failed' || status === 'solving' || !played) return s.fen;
    return play(s.fen, played).fen();
  }

  if (!queue) return <p className="muted">Loading puzzles...</p>;

  const side = puzzle && (puzzle.fen.split(' ')[1] === 'b' ? 'black' : 'white');

  return (
    <section>
      <h1>Puzzles</h1>
      {sessionDef ? (
        <p className="card" data-testid="session-banner">
          <strong>{sessionDef.title}.</strong> {sessionDef.description}
          {focus && session === 'tactics' && ` Practicing ${describeFilter(filter)}.`}{' '}
          {!ended && (
            <button type="button" className="nav-link" onClick={() => setEnded(true)}>
              End session
            </button>
          )}
        </p>
      ) : focus ? (
        <p className="card">
          Practicing {describeFilter(filter)}: {queue.length} puzzles.{' '}
          <button type="button" className="nav-link" onClick={onClearFilter}>
            Back to all puzzles
          </button>
        </p>
      ) : null}
      {session && (ended || !queue.length) ? (
        <SessionEnd session={session} summary={summary} />
      ) : (
        <>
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

          {!puzzle || !step ? (
            <div className="card">
              <p>{focus ? 'That was the last one.' : 'No puzzles due right now.'}</p>
              <p className="muted">
                Puzzles come from mistakes in your analyzed games. Solved puzzles come back after 1
                day, 3 days, then longer, and retire after 4 solves in a row.
              </p>
              <button type="button" className="secondary" onClick={() => go('overview')}>
                What should I do next?
              </button>
            </div>
          ) : (
            <div
              className="puzzle"
              data-testid="puzzle"
              data-fen={step.fen}
              data-best={step.bestUci}
              data-status={status}
            >
              <Board
                key={puzzle.id}
                fen={boardFen(step)}
                orientation={side!}
                onMove={status === 'solving' ? onMove : undefined}
                arrow={status === 'failed' ? step.bestUci : null}
                lastMove={status === 'failed' ? null : lastMove}
              />
              <div className="puzzle-side">
                <p>
                  <span className={`kind-${puzzle.kind}`}>{KIND_LABEL[puzzle.kind]}.</span>
                  {puzzle.dejaVu && (
                    <span className="badge" title="You keep reaching this position or structure">
                      Deja vu
                    </span>
                  )}
                </p>
                <p>
                  Find the best move for {side === 'black' ? 'Black' : 'White'}.
                  {puzzle.moves > 1 && (
                    <span className="muted">
                      {' '}
                      Move {moveNo} of {puzzle.moves}.
                    </span>
                  )}
                </p>
                {engineError && <p className="error">{engineError}</p>}
                {status === 'checking' && <p className="muted">Checking your move...</p>}
                {status === 'replying' && <p className="muted">Good. Your opponent replies...</p>}
                {status === 'solved' && <p className="result-win">Correct.</p>}
                {(status === 'solved' || status === 'failed') && xp !== null && (
                  <p className="xp-gain" data-testid="xp-gain">
                    +{xp} XP
                  </p>
                )}
                {status === 'failed' && (
                  <p className="result-loss">Not quite. The arrow shows the best move.</p>
                )}
                {(status === 'solved' || status === 'failed') && (
                  <p>
                    <button type="button" onClick={nextPuzzle}>
                      Next puzzle
                    </button>{' '}
                    <span className="muted small">or press N</span>
                  </p>
                )}
                {status === 'solving' && (
                  <div className="row">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => void finish(puzzle, false)}
                      title="Counts as a miss, so the puzzle comes back sooner"
                    >
                      Show the answer
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={nextPuzzle}
                      title="Not counted; it stays in the queue"
                    >
                      Skip
                    </button>
                  </div>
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
        </>
      )}
      {/* Below the board, so the puzzle stays the first thing on the page. */}
      {!sessionDef && !focus && <SessionPicker />}
    </section>
  );
}
