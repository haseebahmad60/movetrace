import { useCallback, useEffect, useRef, useState } from 'react';
import { type ReviewedMove } from '@movetrace/core';
import { judgeMove } from '../puzzles/puzzles';
import { reportError } from '../errors';
import { useRefusedMove } from '../puzzles/puzzle-parts';

export type LearnStatus = 'find' | 'checking' | 'wrong' | 'solved' | 'shown';
export type LearnResult = 'solved' | 'helped' | 'shown';

/**
 * "Learn from your mistakes" for one game (D-094), after the idea in Lichess: each of your
 * errors comes back as a question on the review's board. Any move that loses less than an
 * inaccuracy counts. The attempts are not puzzle attempts: they change no schedule and no
 * rating, because you have just seen the game.
 */
export function useLearn(errors: ReviewedMove[]) {
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<LearnStatus>('find');
  /** The last move tried, in UCI. */
  const [tried, setTried] = useState<string | null>(null);
  const [why, setWhy] = useState<string[]>([]);
  const [hint, setHint] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [results, setResults] = useState<ReadonlyMap<number, LearnResult>>(new Map());
  const { board: refusedBoard, show: showRefused, clear: clearRefused } = useRefusedMove();
  /** Goes up when the question changes, so a late engine answer is dropped. */
  const run = useRef(0);
  useEffect(
    () => () => {
      run.current++;
    },
    [],
  );

  const move = errors[index] ?? null;

  const goTo = useCallback(
    (i: number) => {
      run.current++;
      setIndex(i);
      setStatus('find');
      setTried(null);
      setWhy([]);
      setHint(false);
      setProblem(null);
      clearRefused();
    },
    [clearRefused],
  );

  const finish = useCallback((ply: number, r: LearnResult) => {
    setResults((old) => new Map(old).set(ply, r));
  }, []);

  const answer = useCallback(
    async (uci: string) => {
      if (!move?.bestUci) return;
      const mine = ++run.current;
      const helped = hint || status === 'wrong';
      setTried(uci);
      setStatus('checking');
      setProblem(null);
      clearRefused();
      try {
        const verdict = await judgeMove(
          {
            fen: move.fenBefore,
            ply: move.ply,
            bestUci: move.bestUci,
            expectedWin: move.winBefore,
            mistakeUci: move.uci,
          },
          uci,
        );
        if (run.current !== mine) return;
        if (verdict.correct) {
          setWhy([]);
          setStatus('solved');
          finish(move.ply, helped ? 'helped' : 'solved');
        } else {
          setWhy(verdict.why);
          setStatus('wrong');
          showRefused(move.fenBefore, uci);
        }
      } catch (err) {
        if (run.current !== mine) return;
        reportError(err, 'Learn from your mistakes');
        setProblem("Stockfish couldn't check that move. Try it again.");
        setTried(null);
        setStatus('find');
      }
    },
    [move, hint, status, finish, showRefused, clearRefused],
  );

  const showAnswer = useCallback(() => {
    if (!move) return;
    run.current++;
    setWhy([]);
    setTried(null);
    setStatus('shown');
    finish(move.ply, 'shown');
  }, [move, finish]);

  const restart = useCallback(() => {
    setResults(new Map());
    goTo(0);
  }, [goTo]);

  return {
    move,
    index,
    status,
    tried,
    why,
    hint,
    problem,
    /** The wrong move on the board, for the moment before the piece goes back. */
    refusedBoard,
    results,
    answer,
    showAnswer,
    showHint: () => setHint(true),
    next: () => goTo(index + 1),
    goTo,
    restart,
  };
}

export type Learn = ReturnType<typeof useLearn>;
