import { useCallback, useEffect, useRef, useState } from 'react';
import {
  lineSteps,
  pliesFromPgn,
  positionKey,
  stillWinning,
  WIN_BACK_MOVES,
} from '@movetrace/core';
import { reportError } from '../../errors';
import { saveNotWon, saveWonBack, type SlippedGame } from '../../slipped-wins';
import { firstTurn, holdWin, type WinTurn } from '../../win-back';
import { useRefusedMove } from '../puzzle-parts';

/**
 * loading: Stockfish takes a first look at the position. yours: the player's turn. checking:
 * Stockfish looks at the move. reply: the move held, and the answer comes. done: won back.
 * notWon: the first look says that the position was not won after all.
 */
export type WinPhase = 'loading' | 'yours' | 'checking' | 'reply' | 'done' | 'notWon';

/** How long the player's move stays on the board before Stockfish answers. */
const REPLY_MS = 500;

/**
 * One round of "Win it back" (D-525): the player stays winning for WIN_BACK_MOVES moves, or
 * gives mate. After a move that lets the win slip the piece goes back, and the round goes on.
 */
export function useWinBack({ game, from, slip, win: winAtStart, after }: SlippedGame) {
  const [plies] = useState(() => pliesFromPgn(game.pgn));
  const start = plies[from]!.fenBefore;
  const [turn, setTurn] = useState<WinTurn | null>(null);
  const [phase, setPhase] = useState<WinPhase>('loading');
  /** What the board shows: the player's turn, or the position after their move. */
  const [shown, setShown] = useState<{ fen: string; lastMove: string | null }>({
    fen: start,
    lastMove: plies[from - 1]?.uci ?? null,
  });
  const [win, setWin] = useState(winAtStart);
  const [held, setHeld] = useState(0);
  const [slips, setSlips] = useState(0);
  /** The last move that let the win slip, until the player finds another one. */
  const [slipped, setSlipped] = useState<{ san: string; why: string[] } | null>(null);
  const [help, setHelp] = useState<'none' | 'hint' | 'answer'>('none');
  /** A hint was used on any move of this round. */
  const [helped, setHelped] = useState(false);
  const [mate, setMate] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { board: refusedBoard, show: showRefused, clear: clearRefused } = useRefusedMove();
  /** Goes up with every question, so a late answer of the engine is dropped. */
  const run = useRef(0);

  useEffect(
    () => () => {
      run.current++;
    },
    [],
  );

  /** Goes up with every try to start Stockfish. */
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    firstTurn(start).then(
      (first) => {
        if (cancelled) return;
        setWin(first.win);
        setTurn(first);
        setPhase(stillWinning(first.win) ? 'yours' : 'notWon');
        if (!stillWinning(first.win))
          saveNotWon(game.id).catch((err: unknown) => reportError(err, 'Win it back'));
      },
      (err: unknown) => {
        reportError(err, 'Win it back');
        if (!cancelled) setProblem('Stockfish could not start. Try again, or reload the page.');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [start, game.id, attempt]);

  const answer = useCallback(
    async (uci: string) => {
      const played = turn && lineSteps(turn.fen, [uci])[0];
      if (!played || phase !== 'yours') return;
      const mine = ++run.current;
      const stale = () => run.current !== mine;
      const before = shown;
      clearRefused();
      setSlipped(null);
      setProblem(null);
      setPhase('checking');
      setShown({ fen: played.fen, lastMove: uci });
      try {
        const lost = plies[slip];
        const inGame =
          lost?.uci === uci && positionKey(lost.fenBefore) === positionKey(turn.fen)
            ? after
            : undefined;
        const a = await holdWin(turn, uci, inGame);
        if (stale()) return;
        if (!a.holds) {
          setSlips(slips + 1);
          setSlipped({ san: played.san, why: a.why });
          setShown(before);
          setPhase('yours');
          showRefused(turn.fen, uci);
          return;
        }
        setWin(a.win);
        setHeld(held + 1);
        if (!a.next || held + 1 >= WIN_BACK_MOVES) {
          setMate(!a.next);
          setPhase('done');
          await saveWonBack(game.id, slips === 0 && !helped).catch((err: unknown) => {
            reportError(err, 'Saving a game won back');
            setProblem("This couldn't be saved, so it doesn't count.");
          });
          return;
        }
        setPhase('reply');
        await new Promise((resolve) => setTimeout(resolve, REPLY_MS));
        if (stale()) return;
        setTurn(a.next);
        setShown({ fen: a.next.fen, lastMove: a.reply });
        setHelp('none');
        setPhase('yours');
      } catch (err) {
        if (stale()) return;
        reportError(err, 'Win it back');
        setProblem("Stockfish couldn't check that move. Try it again.");
        setShown(before);
        setPhase('yours');
      }
    },
    [
      turn,
      phase,
      shown,
      held,
      slips,
      helped,
      plies,
      slip,
      after,
      game.id,
      showRefused,
      clearRefused,
    ],
  );

  const showHelp = useCallback(() => {
    setHelped(true);
    setHelp((h) => (h === 'none' ? 'hint' : 'answer'));
  }, []);

  return {
    /** The moves of the game, for what happened in it. */
    plies,
    phase,
    turn,
    shown,
    /** A move that let the win slip, for the moment it stays on the board. */
    refusedBoard,
    win,
    held,
    slips,
    slipped,
    help,
    helped,
    mate,
    problem,
    answer,
    showHelp,
    /** After a problem at the start. */
    retry: () => {
      setProblem(null);
      setAttempt(attempt + 1);
    },
  };
}
