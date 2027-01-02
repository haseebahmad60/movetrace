import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  asksForRepeated,
  dailyLength,
  isClearPuzzle,
  sessionLength,
  type MistakeFilter,
  type Puzzle,
  type ReviewState,
  type SessionId,
} from '@movetrace/core';
import { dueIn } from '../ui/dates';
import { db } from '../data/db';
import { reportError } from '../errors';
import { needsEngine, preparePuzzle } from './explain';
import { heavy } from '../data/heavy';
import { loadPuzzleQueue, type PuzzleOrder, type PuzzleShow } from './puzzle-queue';
import { EMPTY, puzzleAt, puzzleReducer, type PuzzleState } from './puzzle-state';
import { useStopAhead } from './check-engine';
import { judgeMove, nextStep, prepareStep, recordAttempt } from './puzzles';
import { lastRepeated } from '../dejavu/repeated';
import { loadProgress } from '../progress/progress';
import { skipPuzzle } from './skips';
import { flushSync } from '../account/sync';
import { buzz, sanOf, useRefusedMove } from './puzzle-parts';
import { pref } from '../settings/prefs';

/** A right move stays on the board at least this long before the opponent answers. */
const REPLY_MS = 350;

interface RunOptions {
  filter: MistakeFilter;
  session: SessionId | null;
  first: string | null;
  order: PuzzleOrder;
  show: PuzzleShow;
  /** Called with every puzzle that comes on the board. */
  onNew: () => void;
}

/**
 * A run through the puzzle queue: loads it, asks the engine, saves the results. What the page
 * knows is in the reducer (puzzle-state.ts); here is everything that takes time.
 */
export function usePuzzleRun({ filter, session, first, order, show, onNew }: RunOptions) {
  const [state, dispatch] = useReducer(puzzleReducer, EMPTY);
  const { status, step, moveNo } = state;
  /** Goes up when the player wants another set like the last one. */
  const [round, setRound] = useState(0);
  const puzzle = puzzleAt(state);
  const upcoming = puzzleAt(state, 1);
  /** The wrong move on the board, for the moment before the piece goes back. */
  const { board: refusedBoard, show: showRefused, clear: clearRefused } = useRefusedMove();

  const started = useRef(0);
  /**
   * Goes up with every puzzle that comes on the board. The engine and the database answer
   * later, and an answer about a puzzle that is gone must not touch the new one (D-440).
   */
  const turn = useRef(0);
  /** The turn whose result is saved: each puzzle on the board counts once. */
  const saved = useRef(-1);

  /** Call this together with every action that puts another puzzle on the board. */
  const newTurn = useCallback(() => {
    turn.current++;
    started.current = Date.now();
    clearRefused();
    onNew();
  }, [clearRefused, onNew]);

  // Leaving the page ends the session: send the results now instead of after the delay.
  useEffect(() => () => flushSync(), []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // Which puzzles are deja vu: the answer of last time will do, so nothing waits for it.
      // Only a set of deja vu puzzles needs the newest one (D-470).
      const repeated = new Set(await (filter.dejaVu ? heavy.repeated() : lastRepeated()));
      const limit =
        session === 'daily'
          ? dailyLength((await loadProgress()).today)
          : session
            ? sessionLength(session)
            : undefined;
      const worstFirst = session === 'blunders';
      return loadPuzzleQueue(order, filter, { first, repeated, limit, worstFirst, show });
    };
    load().then(
      (queue) => {
        if (cancelled) return;
        newTurn();
        dispatch({ type: 'loaded', queue });
      },
      (error: unknown) => !cancelled && dispatch({ type: 'broken', error }),
    );
    return () => {
      cancelled = true;
    };
  }, [order, show, filter, session, first, round, newTurn]);

  // A puzzle without its engine line gets one before it starts (preparePuzzle), so it is
  // as long as its idea. The next puzzle is prepared while this one is being solved. One that
  // turns out to have too many right answers leaves the queue (D-550), unless it is the last.
  const { prepared } = state;
  const waiting = state.queue?.length ?? 0;
  useEffect(() => {
    let cancelled = false;
    const open = (p: Puzzle | undefined) => p && needsEngine(p) && !prepared.has(p.id);
    const p = open(puzzle) ? puzzle : open(upcoming) ? upcoming : undefined;
    if (!p) return;
    void preparePuzzle(p).then((ready) => {
      if (cancelled) return;
      if (!isClearPuzzle(ready) && !asksForRepeated(filter) && waiting > 1) {
        if (p === puzzle) newTurn();
        dispatch({ type: 'dropped', id: p.id });
        return;
      }
      if (p === puzzle) started.current = Date.now();
      dispatch({ type: 'prepared', puzzle: ready });
    });
    return () => {
      cancelled = true;
    };
  }, [puzzle, upcoming, prepared, waiting, filter, newTurn]);

  // The answer to the right move is worked out while the player looks for it (D-635).
  const ready = !!puzzle && (!needsEngine(puzzle) || prepared.has(puzzle.id));
  const maxMoves = puzzle?.moves ?? 0;
  useEffect(() => {
    if (ready && step && status === 'solving') return prepareStep(step, moveNo, maxMoves);
  }, [ready, step, status, moveNo, maxMoves]);
  useStopAhead();

  /** Shows the result at once and saves it. What it was worth follows (D-636). */
  const finish = async (p: Puzzle, solved: boolean, usedHelp: boolean, movesDone: number) => {
    const mine = turn.current;
    if (saved.current === mine) return;
    saved.current = mine;
    dispatch({ type: 'finished', solved, clean: solved && !usedHelp });
    const seconds = Math.round((Date.now() - started.current) / 1000);
    const result = await recordAttempt(p, solved, seconds, usedHelp, movesDone).catch(
      (err: unknown) => {
        reportError(err, 'Saving a puzzle');
        return null;
      },
    );
    const outcome = result && {
      xp: result.xp,
      rating: result.rating,
      schedule: describeSchedule(result.review, result.early),
    };
    if (turn.current === mine) dispatch({ type: 'saved', outcome });
    // The session counts it also when the player is on the next puzzle already.
    if (!session || !result) return;
    const m = await db.mistakes.get(p.id);
    const { motifs = [], phase = 'middlegame' } = m ?? {};
    const counted = { puzzleId: p.id, solved, seconds, kind: p.kind, motifs, phase };
    dispatch({ type: 'counted', result: counted });
  };

  const onMove = async (uci: string) => {
    if (!puzzle || !step || status !== 'solving' || saved.current === turn.current) return;
    const mine = turn.current;
    const gone = () => turn.current !== mine;
    const usedHelp = helpUsed(state);
    clearRefused();
    dispatch({ type: 'moved', uci });
    let next: Awaited<ReturnType<typeof nextStep>>;
    try {
      const verdict = await judgeMove(step, uci);
      if (gone()) return;
      if (!verdict.correct) {
        dispatch({ type: 'refused', move: { san: sanOf(step.fen, uci), ...verdict } });
        showRefused(step.fen, uci, verdict.close);
        if (!verdict.close) buzz('wrong');
        // Who leaves now has still seen it, so it isn't the first one again next time (D-652).
        if (!verdict.close && !state.wrong) void skipPuzzle(puzzle.id).catch(() => undefined);
        const over = !verdict.close && state.wrong > 0;
        return over ? finish(puzzle, false, true, moveNo - 1) : undefined;
      }
      const last = moveNo >= puzzle.moves;
      dispatch({ type: 'accepted', uci, last });
      if (last) buzz();
      if (last) return finish(puzzle, true, usedHelp, moveNo);
      const shown = new Promise((resolve) => setTimeout(resolve, REPLY_MS));
      const onReply = (reply: string, fen: string) =>
        void shown.then(() => gone() || dispatch({ type: 'answered', reply, fen }));
      [next] = await Promise.all([nextStep(step, uci, moveNo, puzzle.moves, { onReply }), shown]);
      if (gone()) return;
    } catch (err) {
      // The engine broke (it is replaced on the next try). Let the player move again.
      reportError(err, 'Judging a puzzle move');
      if (!gone()) dispatch({ type: 'engineFailed' });
      return;
    }
    // No reply possible (the game ended): the line is complete.
    if (!next) return finish(puzzle, true, usedHelp, moveNo);
    dispatch({ type: 'replied', reply: next.reply, next: next.next });
  };

  const nextPuzzle = () => {
    newTurn();
    dispatch({ type: 'next', session: session !== null });
  };

  return {
    state,
    dispatch,
    puzzle,
    /** The puzzle on the board still waits for the engine. */
    preparing: !!puzzle && needsEngine(puzzle) && !prepared.has(puzzle.id),
    refusedBoard,
    onMove,
    nextPuzzle,
    /** Another set of the same kind, when one is done. */
    again: () => setRound((n) => n + 1),
    showAnswer: () => {
      if (!puzzle) return;
      dispatch({ type: 'gaveUp' });
      void finish(puzzle, false, true, moveNo - 1);
    },
    skip: () => {
      if (!puzzle) return;
      const mine = turn.current;
      // Saved first: a reload right after the next puzzle shows must not lose it.
      void skipPuzzle(puzzle.id)
        .catch((err: unknown) => reportError(err, 'Skipping a puzzle'))
        // A double click skips one puzzle, not two.
        .then(() => turn.current === mine && nextPuzzle());
    },
  };
}

/** A hint or the second try: the puzzle comes back soon, also when it is solved. */
export const helpUsed = (s: Pick<PuzzleState, 'wrong' | 'helped'>) => s.wrong > 0 || s.helped;

/** When the puzzle comes back, in one sentence. */
function describeSchedule(r: ReviewState, early: boolean): string {
  const when = dueIn(r.dueAt);
  if (r.retired)
    return early
      ? 'Extra practice: this one is already retired.'
      : `Solved ${r.successStreak} reviews in a row, so this one is retired.`;
  if (early) return `Extra practice: its next review is still due ${when}.`;
  const where = pref('repeats') === 'on' ? '' : ' under Repeats';
  if (r.intervalDays) return `It comes back${where} ${when}.`;
  return `You will see it again tomorrow${where}.`;
}
