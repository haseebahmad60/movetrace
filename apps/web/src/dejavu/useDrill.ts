import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DRILL_MOVES,
  lineSteps,
  type DrillState,
  type Spot,
  type SpotPosition,
} from '@movetrace/core';
import { saveDrillRound } from './drills';
import { useStopAhead } from '../puzzles/check-engine';
import { judgeMove, nextStep, prepareStep, type LineStep } from '../puzzles/puzzles';
import { reportError } from '../errors';
import { useRefusedMove } from '../puzzles/puzzle-parts';

export type DrillPhase = 'find' | 'checking' | 'wrong' | 'reply' | 'round-done';

/** How long the player's move stays on the board before the engine's answer appears. */
const REPLY_DELAY = 450;

/** The positions a drill can ask: those where the engine's move is known. */
export const drillPositions = (spot: Spot) => spot.positions.filter((p) => p.bestUci);

/** The first question of a round, judged against the player's usual win chance there. */
function firstStep(p: SpotPosition): LineStep {
  return { fen: p.fen, ply: p.ply, bestUci: p.bestUci!, expectedWin: p.winBefore ?? 50 };
}

/**
 * Plays a deja vu position against the engine (D-132). One round is up to DRILL_MOVES good
 * moves from the position; the engine answers each one. A miss or a hint makes the round
 * not clean. DRILL_ROUNDS clean rounds in a row finish the drill.
 *
 * When the same mistake was made in several positions, a clean round moves on to the next
 * one, so the player learns the idea and not one picture (D-232). After a miss the same
 * position comes again.
 */
export function useDrill(spot: Spot) {
  // Fixed for the whole drill: new analyses must not swap the question.
  const [positions] = useState(() => drillPositions(spot));
  const [at, setAt] = useState(0);
  const position = positions[at % positions.length]!;
  const [step, setStep] = useState<LineStep>(() => firstStep(position));
  const [moves, setMoves] = useState(0);
  const [phase, setPhase] = useState<DrillPhase>('find');
  /** What the board shows: the step's position, or the one after the player's move. */
  const [shown, setShown] = useState<{ fen: string; lastMove: string | null }>({
    fen: position.fen,
    lastMove: null,
  });
  const [tried, setTried] = useState<string | null>(null);
  const [why, setWhy] = useState<string[]>([]);
  const [help, setHelp] = useState<'none' | 'hint' | 'answer'>('none');
  const [clean, setClean] = useState(true);
  const [state, setState] = useState<DrillState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { board: refusedBoard, show: showRefused, clear: clearRefused } = useRefusedMove();
  /** Goes up with every question, so a late engine answer is dropped. */
  const run = useRef(0);
  useEffect(
    () => () => {
      run.current++;
    },
    [],
  );

  // The answer to the right move is worked out while the player looks for it (D-635).
  const thinking = phase === 'find' || phase === 'wrong';
  useEffect(() => {
    if (thinking) return prepareStep(step, moves + 1, DRILL_MOVES);
  }, [thinking, step, moves]);
  useStopAhead();

  const answer = useCallback(
    async (uci: string) => {
      const mine = ++run.current;
      const stale = () => run.current !== mine;
      const played = lineSteps(step.fen, [uci])[0];
      if (!played || (phase !== 'find' && phase !== 'wrong')) return;
      clearRefused();
      setTried(uci);
      setProblem(null);
      setPhase('checking');
      setShown({ fen: played.fen, lastMove: uci });
      try {
        // A move that went wrong here in a game is never right, whatever a quick check says.
        const known =
          moves === 0 &&
          spot.visits.some((v) => v.key === position.key && v.san === played.san && v.slip);
        const verdict = await judgeMove(known ? { ...step, mistakeUci: uci } : step, uci);
        if (stale()) return;
        if (!verdict.correct) {
          setWhy(verdict.why);
          setClean(false);
          setPhase('wrong');
          setShown({ fen: step.fen, lastMove: null });
          showRefused(step.fen, uci);
          return;
        }
        setWhy([]);
        const next = await nextStep(step, uci, moves + 1, DRILL_MOVES);
        if (stale()) return;
        if (!next) {
          const saved = await saveDrillRound(spot, clean);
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
        reportError(err, 'Deja vu drill');
        setProblem("Stockfish couldn't check that move. Try it again.");
        setShown({ fen: step.fen, lastMove: null });
        setPhase('find');
      }
    },
    [step, phase, moves, clean, spot, position, showRefused, clearRefused],
  );

  const nextRound = useCallback(() => {
    run.current++;
    const next = clean ? at + 1 : at;
    const p = positions[next % positions.length]!;
    setAt(next);
    setStep(firstStep(p));
    setShown({ fen: p.fen, lastMove: null });
    setMoves(0);
    setTried(null);
    setWhy([]);
    setHelp('none');
    setClean(true);
    setProblem(null);
    setPhase('find');
  }, [at, clean, positions]);

  const showHelp = useCallback(() => {
    setClean(false);
    setHelp((h) => (h === 'none' ? 'hint' : 'answer'));
  }, []);

  return {
    step,
    /** Which of the spot's positions this round asks, from 1, and how many there are. */
    positionNo: (at % positions.length) + 1,
    positionCount: positions.length,
    moves,
    phase,
    shown,
    /** A wrong move, for the moment it stays on the board. */
    refusedBoard,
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
