import { sideToMove, winFor, type Eval } from '@movetrace/core';
import { checkPosition } from '../puzzles/check-engine';
import { judgeMove, play, type LineStep } from '../puzzles/puzzles';

/** What the engine says to one move, and what it plays back. */
export interface Answer {
  good: boolean;
  /** Not good, but it loses little: there was only something better (D-190). */
  close: boolean;
  /** Why the move is not good, in short sentences. Empty for a good one. */
  why: string[];
  /** The player's win chance (0-100) after the move. */
  win: number;
  /** The engine's score after the move, White's view, for the eval bar. */
  eval: Eval | null;
  /** The engine's reply, or null when the player's move ended the game. */
  reply: string | null;
  /** The player's next turn, or null when the game is over. */
  next: LineStep | null;
  /** How the game ended, if it did. */
  end: 'win' | 'loss' | 'draw' | null;
}

/**
 * Plays one move from a mistake's position against the engine (D-181). The move is judged
 * like an answer in "Learn from your mistakes" (goodAnswer), and then the engine replies,
 * good move or not: seeing the punishment on the board explains more than a sentence.
 * The win chance after the move is what the next move is judged against.
 */
export async function answerMove(step: LineStep, uci: string): Promise<Answer> {
  const after = play(step.fen, uci);
  if (after.isCheckmate())
    return {
      good: true,
      close: false,
      why: [],
      win: 100,
      eval: { mate: 0 },
      reply: null,
      next: null,
      end: 'win',
    };
  const verdict = await judgeMove(step, uci);
  const why = verdict.correct ? [] : verdict.why;
  const close = !verdict.correct && verdict.close;
  if (after.isGameOver())
    return {
      good: verdict.correct,
      close,
      why,
      win: 50,
      eval: { cp: 0 },
      reply: null,
      next: null,
      end: 'draw',
    };
  const { eval: score, bestUci, pv } = await checkPosition(after.fen());
  const win = winFor(score, sideToMove(step.fen));
  if (!bestUci)
    return {
      good: verdict.correct,
      close,
      why,
      win,
      eval: score,
      reply: null,
      next: null,
      end: null,
    };
  const back = play(after.fen(), bestUci);
  const over = back.isGameOver();
  return {
    good: verdict.correct,
    close,
    why,
    win,
    eval: score,
    reply: bestUci,
    next: over
      ? null
      : { fen: back.fen(), ply: step.ply + 2, bestUci: pv[1] ?? '', expectedWin: win },
    end: !over ? null : back.isCheckmate() ? 'loss' : 'draw',
  };
}

/**
 * The turn of the other side after a move, for when you play their moves too (D-650). The
 * engine's reply is the best move there, and their win chance is what your move left them.
 */
export function otherSide(step: LineStep, fen: string, answer: Answer): LineStep | null {
  if (!answer.reply) return null;
  return { fen, ply: step.ply + 1, bestUci: answer.reply, expectedWin: 100 - answer.win };
}
