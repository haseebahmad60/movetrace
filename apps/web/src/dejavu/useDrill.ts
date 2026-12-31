import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DRILL_MOVES,
  DRILL_ROUNDS,
  lineSteps,
  type DrillState,
  type Spot,
  type SpotPosition,
} from '@movetrace/core';
import { drillOf, loadDrills, saveDrillRound } from './drills';
import { useStopAhead } from '../puzzles/check-engine';
import { judgeMove, nextStep, prepareStep, type LineStep } from '../puzzles/puzzles';
import { reportError } from '../errors';
import { useRefusedMove } from '../puzzles/puzzle-parts';

export type DrillPhase = 'find' | 'checking' | 'wrong' | 'reply' | 'round-done';

/** How long the player's move stays on the board before the engine's answer appears. */
const REPLY_DELAY = 450;

/**
 * The positions a drill asks: those where the engine's move is known, and only one for each
 * answer. Two nearly equal positions with the same good move would be the same exercise
 * twice (D-640).
 */
export function drillPositions(spot: Pick<Spot, 'positions'>): SpotPosition[] {
  const answers = new Set<string>();
  return spot.positions
    .filter((p) => p.bestUci && !answers.has(p.bestUci) && answers.add(p.bestUci))
    .slice(0, DRILL_ROUNDS);
}

/** One move the drill asks for, and the board it is asked on. */
interface Question {
  step: LineStep;
  /** Moves played before it in the round. */
  moves: number;
  shown: { fen: string; lastMove: string | null };
}

/** The first question of a round, judged against the player's usual win chance there. */
function firstStep(p: SpotPosition): LineStep {
  return { fen: p.fen, ply: p.ply, bestUci: p.bestUci!, expectedWin: p.winBefore ?? 50 };
}

const firstQuestion = (p: SpotPosition): Question => ({
  step: firstStep(p),
  moves: 0,
  shown: { fen: p.fen, lastMove: null },
});

/**
 * Plays a deja vu position against the engine (D-132). One round is up to DRILL_MOVES good
 * moves from the position; the engine answers each one. Moves found without help are never
 * asked twice: after a miss or a hint, the next round asks only for the moves that needed it
 * (D-640).
 *
 * When the mistake was made in several positions with different answers, each one is asked
 * once (D-232). The drill is done when all of them went right.
 */
export function useDrill(spot: Spot) {
  // Fixed for the whole drill: new analyses must not swap the question.
  const [positions] = useState(() => drillPositions(spot));
  const [at, setAt] = useState(0);
  const position = positions[at]!;
  const [step, setStep] = useState<LineStep>(() => firstStep(position));
  const [moves, setMoves] = useState(0);
  const [phase, setPhase] = useState<DrillPhase>('find');
  /** What the board shows: the step's position, or the one after the player's move. */
  const [shown, setShown] = useState<{ fen: string; lastMove: string | null }>({
    fen: position.fen,
    lastMove: null,
  });
  /** The same before the player touched it, to go back to after a wrong move. */
  const [asked, setAsked] = useState(shown);
  const [tried, setTried] = useState<string | null>(null);
  const [why, setWhy] = useState<string[]>([]);
  const [help, setHelp] = useState<'none' | 'hint' | 'answer'>('none');
  /** The moves of this round that needed help or a second try. */
  const [missed, setMissed] = useState<Question[]>([]);
  /** After a round with misses: the moves still to ask again, the current one first. */
  const [again, setAgain] = useState<Question[]>([]);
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

  const ask = useCallback((q: Question) => {
    setStep(q.step);
    setMoves(q.moves);
    setShown(q.shown);
    setAsked(q.shown);
    setTried(null);
    setWhy([]);
    setHelp('none');
    setPhase('find');
  }, []);

  // A drill left halfway goes on at the position after those that went right.
  useEffect(() => {
    loadDrills()
      .then((all) => {
        const done = drillOf(all, spot)?.clean ?? 0;
        const next = positions[done];
        if (!done || !next || run.current) return;
        setAt(done);
        ask(firstQuestion(next));
      })
      .catch((err: unknown) => reportError(err, 'Deja vu drill'));
    // Only when the drill opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Notes that the current move needed help. */
  const miss = useCallback(() => {
    const q: Question = { step, moves, shown: asked };
    setMissed((all) => (all.some((m) => m.step === step) ? all : [...all, q]));
  }, [step, moves, asked]);

  // The answer to the right move is worked out while the player looks for it (D-635). Nothing
  // follows a move that is asked again (D-640).
  const thinking = phase === 'find' || phase === 'wrong';
  useEffect(() => {
    if (thinking && !again.length) return prepareStep(step, moves + 1, DRILL_MOVES);
  }, [thinking, again, step, moves]);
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
          miss();
          setPhase('wrong');
          setShown({ fen: step.fen, lastMove: null });
          showRefused(step.fen, uci);
          return;
        }
        setWhy([]);
        // A move that is asked again stands alone: what follows it went right already.
        const next = again.length ? null : await nextStep(step, uci, moves + 1, DRILL_MOVES);
        if (stale()) return;
        if (!next && again.length < 2) {
          const saved = await saveDrillRound(spot, !missed.length, positions.length);
          if (stale()) return;
          setMoves(moves + 1);
          setState(saved);
          setPhase('round-done');
          return;
        }
        setPhase('reply');
        await new Promise((resolve) => setTimeout(resolve, REPLY_DELAY));
        if (stale()) return;
        if (next)
          ask({
            step: next.next,
            moves: moves + 1,
            shown: { fen: next.next.fen, lastMove: next.reply },
          });
        else {
          setAgain(again.slice(1));
          ask(again[1]!);
        }
      } catch (err) {
        if (stale()) return;
        reportError(err, 'Deja vu drill');
        setProblem("Stockfish couldn't check that move. Try it again.");
        setShown({ fen: step.fen, lastMove: null });
        setPhase('find');
      }
    },
    [
      step,
      phase,
      moves,
      missed,
      again,
      miss,
      ask,
      positions,
      spot,
      position,
      showRefused,
      clearRefused,
    ],
  );

  const nextRound = useCallback(() => {
    run.current++;
    setProblem(null);
    setMissed([]);
    setAgain(missed);
    if (missed.length) return ask(missed[0]!);
    const next = (at + 1) % positions.length;
    setAt(next);
    ask(firstQuestion(positions[next]!));
  }, [at, missed, positions, ask]);

  const showHelp = useCallback(() => {
    miss();
    setHelp((h) => (h === 'none' ? 'hint' : 'answer'));
  }, [miss]);

  return {
    step,
    /** Which of the spot's positions this round asks, from 1, and how many there are. */
    positionNo: at + 1,
    positionCount: positions.length,
    moves,
    phase,
    shown,
    /** A wrong move, for the moment it stays on the board. */
    refusedBoard,
    tried,
    why,
    help,
    /** Moves of this round that will be asked again. */
    missed: missed.length,
    /** The round asks only for moves that were missed before. */
    retrying: again.length > 0,
    state,
    problem,
    answer,
    nextRound,
    showHelp,
  };
}
