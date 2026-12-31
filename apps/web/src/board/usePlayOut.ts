import { useCallback, useEffect, useRef, useState } from 'react';
import { sideToMove, type Color, type Eval } from '@movetrace/core';
import { answerMove, otherSide, type Answer } from './playout';
import { play, type LineStep } from '../puzzles/puzzles';
import { reportError } from '../errors';
import { pref, setPref, usePref } from '../settings/prefs';

/** How long your move stays on the board before the engine's reply, so you see both. */
const REPLY_MS = 600;

/** One move you played, for either side, with the engine's answer once it is known. */
export interface Turn {
  step: LineStep;
  uci: string;
  /** The position after your move. */
  fen: string;
  answer: Answer | null;
  /** The engine's reply is on the board. */
  replied: boolean;
  /** The engine doesn't reply: the next move is yours too (D-650). */
  open: boolean;
}

export interface PlayFrom {
  step: LineStep;
  /** Your side. The engine plays the other one, unless you play both. */
  you: Color;
  /** The move that led to this position, when it isn't the game's. */
  lastMove?: string | null;
}

/**
 * Playing a mistake out on the board (D-181): from the position before it, you move, the
 * engine says what it thinks and moves back, and so on until you stop. With "Play both sides"
 * (D-650) the engine only judges, and you choose the reply. Nothing is saved, and puzzles are
 * not affected.
 */
export function usePlayOut() {
  const [from, setFrom] = useState<PlayFrom | null>(null);
  const start = from?.step ?? null;
  const both = usePref('bothSides') === 'on';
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
  const step = !last
    ? start
    : !last.answer
      ? null
      : last.replied
        ? last.answer.next
        : last.open
          ? otherSide(last.step, last.fen, last.answer)
          : null;

  /** Puts the engine's reply on the board after a moment, so you see your own move first. */
  const reply = useCallback(async (before: Turn[], turn: Turn) => {
    const mine = run.current;
    setTurns([...before, { ...turn, open: false }]);
    await new Promise((resolve) => setTimeout(resolve, REPLY_MS));
    if (run.current === mine) setTurns([...before, { ...turn, open: false, replied: true }]);
  }, []);

  const move = useCallback(
    async (from: LineStep, before: Turn[], uci: string) => {
      const mine = ++run.current;
      const turn: Turn = {
        step: from,
        uci,
        fen: play(from.fen, uci).fen(),
        answer: null,
        replied: false,
        open: false,
      };
      setProblem(null);
      setTurns([...before, turn]);
      try {
        const answer = await answerMove(from, uci);
        if (run.current !== mine) return;
        if (!answer.reply) setTurns([...before, { ...turn, answer, replied: true }]);
        // Read now and not at the start: the switch may have changed while the engine searched.
        else if (pref('bothSides') === 'on') setTurns([...before, { ...turn, answer, open: true }]);
        else await reply(before, { ...turn, answer });
      } catch (err) {
        if (run.current !== mine) return;
        reportError(err, 'Playing out a mistake');
        setProblem("Stockfish couldn't answer that move. Try it again.");
        setTurns(before);
      }
    },
    [reply],
  );

  const begin = useCallback(
    (from: PlayFrom, uci?: string) => {
      run.current++;
      setFrom(from);
      setTurns([]);
      setProblem(null);
      if (uci) void move(from.step, [], uci);
    },
    [move],
  );

  const stop = useCallback(() => {
    run.current++;
    setFrom(null);
    setTurns([]);
    setProblem(null);
  }, []);

  /** Back to before your last move. */
  const takeBack = useCallback(() => {
    run.current++;
    setTurns((old) => old.slice(0, -1));
    setProblem(null);
  }, []);

  /**
   * "Play both sides" on or off. On takes the engine's last reply off the board, because that
   * is the move you want to choose. Off lets the engine answer your last move.
   */
  function setBoth(on: boolean) {
    setPref('bothSides', on ? 'on' : 'off');
    // Without an answer yet, the search that is running sees the new choice when it ends.
    if (!last?.answer?.reply) return;
    const before = turns.slice(0, -1);
    if (on) {
      run.current++;
      setTurns([...before, { ...last, replied: false, open: true }]);
    } else if (last.open && sideToMove(last.step.fen) === from?.you) {
      run.current++;
      void reply(before, last);
    }
  }

  const replied = last?.replied ? (last.answer?.reply ?? null) : null;
  // The position on the board: after the reply, after your move, or before the mistake.
  const fen = !last ? (start?.fen ?? null) : replied ? play(last.fen, replied).fen() : last.fen;
  const score: Eval | null = last?.answer?.eval ?? null;

  return {
    active: start !== null,
    start,
    you: from?.you ?? null,
    both,
    setBoth,
    turns,
    fen,
    lastMove: replied ?? last?.uci ?? from?.lastMove ?? null,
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
