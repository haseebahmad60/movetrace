import { useCallback, useEffect, useRef, useState } from 'react';
import { DRILL_MOVES, goodAnswer, lineSteps, type DrillState, type Spot } from '@movetrace/core';
import { saveDrillRound } from '../../drills';
import { judgeMove, nextStep, type LineStep } from '../../puzzles';

export type DrillPhase = 'find' | 'checking' | 'wrong' | 'reply' | 'round-done';

/** How long the player's move stays on the board before the engine's answer appears. */
const REPLY_DELAY = 450;

/** The first question: this position, judged against the player's usual win chance here. */
function firstStep(spot: Spot): LineStep {
  return {
    fen: spot.exampleFen,
    ply: spot.ply,
    bestUci: spot.bestUci!,
    expectedWin: spot.winBefore ?? 50,
  };
}

/**
 * Plays a deja vu position against the engine (D-132). One round is up to DRILL_MOVES good
 * moves from the position; the engine answers each one. A miss or a hint makes the round
 * not clean. DRILL_ROUNDS clean rounds in a row finish the drill.
 */
export function useDrill(spot: Spot) {
  const [step, setStep] = useState<LineStep>(() => firstStep(spot));
  const [moves, setMoves] = useState(0);
  const [phase, setPhase] = useState<DrillPhase>('find');
  /** What the board shows: the step's position, or the one after the player's move. */
  const [shown, setShown] = useState<{ fen: string; lastMove: string | null }>({
    fen: spot.exampleFen,
    lastMove: null,
  });
  const [tried, setTried] = useState<string | null>(null);
  const [why, setWhy] = useState<string[]>([]);
  const [help, setHelp] = useState<'none' | 'hint' | 'answer'>('none');
  const [clean, setClean] = useState(true);
  const [state, setState] = useState<DrillState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Goes up with every question, so a late engine answer is dropped. */
  const run = useRef(0);
  useEffect(
    () => () => {
      run.current++;
    },
    [],
  );

  const answer = useCallback(
    async (uci: string) => {
      const mine = ++run.current;
      const stale = () => run.current !== mine;
      const played = lineSteps(step.fen, [uci])[0];
      if (!played) return;
      setTried(uci);
      setProblem(null);
      setPhase('checking');
      setShown({ fen: played.fen, lastMove: uci });
      try {
        // A move that went wrong here in a game is never right, whatever a quick check says.
        const known = moves === 0 && spot.moves.some((m) => m.san === played.san && m.slips > 0);
        const verdict = await judgeMove(
          known ? { ...step, mistakeUci: uci } : step,
          uci,
          goodAnswer,
        );
        if (stale()) return;
        if (!verdict.correct) {
          setWhy(verdict.why);
          setClean(false);
          setPhase('wrong');
          setShown({ fen: step.fen, lastMove: null });
          return;
        }
        setWhy([]);
        const next = await nextStep(step, uci, moves + 1, DRILL_MOVES);
        if (stale()) return;
        if (!next) {
          const saved = await saveDrillRound(spot.key, clean);
          if (stale()) return;
          setMoves(moves + 1);
          setState(saved);
          setPhase('round-done');
          return;
        }
        setPhase('reply');
        await new Promise((resolve) => setTimeout(resolve, REPLY_DELAY));
        if (stale()) return;
        setMoves(moves + 1);
        setStep(next.next);
        setShown({ fen: next.next.fen, lastMove: next.reply });
        setHelp('none');
        setPhase('find');
      } catch (err) {
        if (stale()) return;
        console.error(err);
        setProblem("Stockfish couldn't check that move. Try it again.");
        setShown({ fen: step.fen, lastMove: null });
        setPhase('find');
      }
    },
    [step, moves, clean, spot],
  );

  const nextRound = useCallback(() => {
    run.current++;
    setStep(firstStep(spot));
    setShown({ fen: spot.exampleFen, lastMove: null });
    setMoves(0);
    setTried(null);
    setWhy([]);
    setHelp('none');
    setClean(true);
    setProblem(null);
    setPhase('find');
  }, [spot]);

  const showHelp = useCallback(() => {
    setClean(false);
    setHelp((h) => (h === 'none' ? 'hint' : 'answer'));
  }, []);

  return {
    step,
    moves,
    phase,
    shown,
    tried,
    why,
    help,
    clean,
    state,
    problem,
    answer,
    nextRound,
    showHelp,
  };
}
