import { useCallback, useEffect, useRef, useState } from 'react';
import type { Eval } from '@movetrace/core';
import { answerMove, type Answer } from './playout';
import { play, type LineStep } from '../puzzles/puzzles';
import { reportError } from '../errors';

/** How long your move stays on the board before the engine's reply, so you see both. */
const REPLY_MS = 600;

/** One of your moves, with the engine's answer once it is known. */
export interface Turn {
  step: LineStep;
  uci: string;
  /** The position after your move. */
  fen: string;
  answer: Answer | null;
  /** The engine's reply is on the board. */
  replied: boolean;
}

/**
 * Playing a mistake out on the board (D-181): from the position before it, you move, the
 * engine says what it thinks and moves back, and so on until you stop. Nothing is saved,
 * and puzzles are not affected.
 */
export function usePlayOut() {
  const [start, setStart] = useState<LineStep | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  /** Goes up when you take back or stop, so a late engine answer is dropped. */
  const run = useRef(0);
  useEffect(
    () => () => {
      run.current++;
    },
    [],
  );

  const last = turns.at(-1) ?? null;
  const step = !last ? start : last.replied ? (last.answer?.next ?? null) : null;

  const move = useCallback(async (from: LineStep, before: Turn[], uci: string) => {
    const mine = ++run.current;
    const turn: Turn = {
      step: from,
      uci,
      fen: play(from.fen, uci).fen(),
      answer: null,
      replied: false,
    };
    setProblem(null);
    setTurns([...before, turn]);
    try {
      const answer = await answerMove(from, uci);
      if (run.current !== mine) return;
      setTurns([...before, { ...turn, answer, replied: !answer.reply }]);
      if (!answer.reply) return;
      await new Promise((resolve) => setTimeout(resolve, REPLY_MS));
      if (run.current !== mine) return;
      setTurns([...before, { ...turn, answer, replied: true }]);
    } catch (err) {
      if (run.current !== mine) return;
      reportError(err, 'Playing out a mistake');
      setProblem("Stockfish couldn't answer that move. Try it again.");
      setTurns(before);
    }
  }, []);

  const begin = useCallback(
    (from: LineStep, uci?: string) => {
      run.current++;
      setStart(from);
      setTurns([]);
      setProblem(null);
      if (uci) void move(from, [], uci);
    },
    [move],
  );

  const stop = useCallback(() => {
    run.current++;
    setStart(null);
    setTurns([]);
    setProblem(null);
  }, []);

  /** Back to before your last move. */
  const takeBack = useCallback(() => {
    run.current++;
    setTurns((old) => old.slice(0, -1));
    setProblem(null);
  }, []);

  const reply = last?.replied ? (last.answer?.reply ?? null) : null;
  // The position on the board: after the reply, after your move, or before the mistake.
  const fen = !last ? (start?.fen ?? null) : reply ? play(last.fen, reply).fen() : last.fen;
  const score: Eval | null = last?.answer?.eval ?? null;

  return {
    active: start !== null,
    start,
    turns,
    fen,
    lastMove: reply ?? last?.uci ?? null,
    score,
    problem,
    begin,
    stop,
    takeBack,
    /** Set while it is your turn. */
    onMove: step ? (uci: string) => void move(step, turns, uci) : undefined,
  };
}

export type PlayOut = ReturnType<typeof usePlayOut>;
