import { useCallback, useEffect, useRef, useState } from 'react';
import {
  lineSteps,
  practiceMoves,
  type PracticePuzzle,
  type PracticeTheme,
  type Rating,
} from '@movetrace/core';
import { reportError } from '../errors';
import { judgePractice, nextPractice, savePractice } from '../practice';
import type { Verdict } from '../puzzles';
import { useRefusedMove } from './puzzle-parts';

/** Puzzles in one set, the same as in the training priority (D-251). */
export const PRACTICE_SET = 10;
/** Every third puzzle is one you missed before, if there is one (as in D-220). */
const AGAIN_EVERY = 3;
/** How long the position before the opponent's move shows, and a right move before the reply. */
const INTRO_MS = 500;
const REPLY_MS = 600;

/**
 * intro: the opponent's move is about to be played. replying: the move was right and the
 * opponent answers. empty: every puzzle near the player's level is done.
 */
export type PracticePhase =
  | 'loading'
  | 'intro'
  | 'solving'
  | 'checking'
  | 'replying'
  | 'solved'
  | 'failed'
  | 'empty'
  | 'offline'
  | 'set-done';

export interface PracticeResult {
  solved: boolean;
  before: Rating;
  after: Rating;
}

/** One set of Lichess puzzles of a theme, each picked at the level the player has by then. */
export function usePractice(theme: PracticeTheme) {
  const [puzzle, setPuzzle] = useState<PracticePuzzle | null>(null);
  const [phase, setPhase] = useState<PracticePhase>('loading');
  /** The player's moves found so far. */
  const [found, setFound] = useState(0);
  /** The moves on the board since the start, the opponent's answers too. */
  const [moves, setMoves] = useState<string[]>([]);
  const [wrong, setWrong] = useState(0);
  const [hinted, setHinted] = useState(false);
  const [helped, setHelped] = useState(false);
  const [refused, setRefused] = useState<
    ({ uci: string } & Extract<Verdict, { correct: false }>) | null
  >(null);
  const { board: refusedBoard, show: showRefused, clear: clearRefused } = useRefusedMove();
  const [results, setResults] = useState<PracticeResult[]>([]);
  /** Puzzles shown in this set, skipped ones too, for the "every third" rule. */
  const asked = useRef(0);
  const skipped = useRef(new Set<string>());
  /** Goes up with every step, so a late answer for an old puzzle is dropped. */
  const run = useRef(0);

  const load = useCallback(async () => {
    const mine = ++run.current;
    const stale = () => run.current !== mine;
    setPhase('loading');
    try {
      asked.current++;
      const again = asked.current % AGAIN_EVERY === 0;
      const p = await nextPractice(theme, again, skipped.current);
      if (stale()) return;
      setPuzzle(p);
      setFound(0);
      setMoves([]);
      setWrong(0);
      setHinted(false);
      setHelped(false);
      setRefused(null);
      clearRefused();
      if (!p) return setPhase('empty');
      setPhase('intro');
      await wait(INTRO_MS);
      if (!stale()) setPhase('solving');
    } catch (err) {
      if (stale()) return;
      // Without internet this is expected, and the page says so.
      if (navigator.onLine) reportError(err, 'Loading Lichess puzzles');
      setPhase('offline');
    }
  }, [theme, clearRefused]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useEffect(
    () => () => {
      run.current++;
    },
    [],
  );

  const solution = puzzle ? lineSteps(puzzle.fen, puzzle.solution) : [];
  const total = puzzle ? practiceMoves(puzzle) : 0;
  /** The position the player has to solve now, and its answer. */
  const at = Math.min(found, Math.max(0, total - 1)) * 2;
  const fen = !puzzle ? null : at === 0 ? puzzle.fen : solution[at - 1]!.fen;
  const best = puzzle?.solution[at] ?? null;

  const finish = useCallback(async (p: PracticePuzzle, solved: boolean, usedHelp: boolean) => {
    setPhase(solved ? 'solved' : 'failed');
    try {
      const { before, after } = await savePractice(p, solved, usedHelp);
      setResults((r) => [
        ...r,
        { solved: solved && !usedHelp, before: before.rating, after: after.rating },
      ]);
    } catch (err) {
      reportError(err, 'Saving a Lichess puzzle');
    }
  }, []);

  const answer = useCallback(
    async (uci: string) => {
      if (!puzzle || !fen || !best || phase !== 'solving') return;
      const mine = ++run.current;
      const stale = () => run.current !== mine;
      clearRefused();
      setPhase('checking');
      setMoves((m) => [...m, uci]);
      const verdict = await judgePractice(fen, best, uci);
      if (stale()) return;
      const usedHelp = helped || wrong > 0;
      if (!verdict.correct) {
        setRefused({ uci, ...verdict });
        showRefused(fen, uci, verdict.close);
        setMoves((m) => m.slice(0, -1));
        if (!verdict.close && wrong > 0) return finish(puzzle, false, true);
        if (!verdict.close) setWrong(1);
        return setPhase('solving');
      }
      setRefused(null);
      // Another checkmate than the known one ends the puzzle too.
      if (uci !== best || found + 1 >= total) {
        setFound(found + 1);
        return finish(puzzle, true, usedHelp);
      }
      setPhase('replying');
      await wait(REPLY_MS);
      if (stale()) return;
      setMoves((m) => [...m, puzzle.solution[found * 2 + 1]!]);
      setFound(found + 1);
      setHinted(false);
      setPhase('solving');
    },
    [puzzle, fen, best, phase, helped, wrong, found, total, finish, showRefused, clearRefused],
  );

  const giveUp = useCallback(() => {
    if (!puzzle) return;
    run.current++;
    // What was wrong with the last try has been read by now.
    setRefused(null);
    void finish(puzzle, false, true);
  }, [puzzle, finish]);

  const next = useCallback(() => {
    if (results.length >= PRACTICE_SET) setPhase('set-done');
    else void load();
  }, [results.length, load]);

  return {
    puzzle,
    phase,
    fen,
    best,
    found,
    total,
    moves,
    solution,
    refused,
    refusedBoard,
    hinted,
    usedHelp: helped || wrong > 0,
    results,
    answer,
    giveUp,
    next,
    retry: load,
    hint: () => {
      setHinted(true);
      setHelped(true);
    },
    skip: () => {
      if (puzzle) skipped.current.add(puzzle.id);
      void load();
    },
    newSet: () => {
      setResults([]);
      asked.current = 0;
      void load();
    },
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
