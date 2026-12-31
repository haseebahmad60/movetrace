import { Chess } from 'chess.js';
import {
  DRAWN,
  explainWrongMove,
  sideToMove,
  stillWinning,
  winFor,
  type PositionHistory,
} from '@movetrace/core';
import { CHECK_DEPTH, puzzleEngine } from '../puzzles/check-engine';

/*
 * Playing a won position on against Stockfish (D-525): is the player still winning after a
 * move, and what does Stockfish answer?
 */

/** The player's turn. */
export interface WinTurn {
  fen: string;
  /** The first position and every move since, so the third repetition is a draw (D-274). */
  history: PositionHistory;
  /** The engine's move. It always holds, so there is a way on from every position. */
  bestUci: string | null;
  /** The player's win chance (0-100) with that move. */
  win: number;
}

/** What became of the win after the player's move. */
export interface WinAnswer {
  holds: boolean;
  /** Why it doesn't, in short sentences. */
  why: string[];
  win: number;
  /** Stockfish's answer and the player's next turn. Null after a slip and after checkmate. */
  reply: string | null;
  next: WinTurn | null;
}

const replay = ({ fen, moves }: PositionHistory): Chess => {
  const chess = new Chess(fen);
  for (const m of moves) chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
  return chess;
};

const search = (fen: string, history: PositionHistory) =>
  puzzleEngine().analyze(fen, CHECK_DEPTH, undefined, history);

/** The first turn. The search also loads the engine, so the first move is judged quickly. */
export async function firstTurn(fen: string): Promise<WinTurn> {
  const history = { fen, moves: [] };
  const { bestUci, eval: score } = await search(fen, history);
  return { fen, history, bestUci, win: winFor(score, sideToMove(fen)) };
}

/** Why the last move made the game a draw, or null when it goes on. */
function drawnBy(game: Chess): string | null {
  const san = game.history().at(-1)!;
  if (game.isStalemate()) return `${san} is stalemate, so the game is a draw.`;
  if (game.isThreefoldRepetition()) return `${san} ${DRAWN.repetition}`;
  if (game.isDrawByFiftyMoves()) return `${san} ${DRAWN.fifty_moves}`;
  return game.isDraw() ? `After ${san} nobody can give mate, so the game is a draw.` : null;
}

/**
 * Judges a move. One search answers everything: the win chance, Stockfish's reply, and the
 * move it expects from the player after that.
 *
 * `inGame` is the win chance that the analysis of the game found after this very move, when it
 * is the one that let the win slip. The worse of the two scores counts then: two searches can
 * disagree, and the mistake from the game must not pass because of that (D-083).
 */
export async function holdWin(turn: WinTurn, uci: string, inGame?: number): Promise<WinAnswer> {
  const history = { fen: turn.history.fen, moves: [...turn.history.moves, uci] };
  const after = replay(history);
  const san = after.history().at(-1)!;
  const slip = (why: string[], win: number) => ({
    holds: false,
    why: inGame === undefined ? why : [`${san} is the move you played in the game.`, ...why],
    win,
    reply: null,
    next: null,
  });
  if (after.isCheckmate()) return { holds: true, why: [], win: 100, reply: null, next: null };
  const drawn = drawnBy(after);
  if (drawn) return slip([drawn], 50);

  const { eval: score, bestUci: reply, pv } = await search(after.fen(), history);
  const answered = { fen: history.fen, moves: [...history.moves, reply!] };
  const back = replay(answered);
  // Stockfish defends, so it takes a draw where there is one.
  const saved = drawnBy(back);
  if (saved) return slip([saved], 50);
  const win = Math.min(winFor(score, sideToMove(turn.fen)), inGame ?? 100);
  if (uci !== turn.bestUci && !stillWinning(win)) {
    const { fen, win: winBefore } = turn;
    const move = { fen, uci, line: pv, winBefore, winAfter: win, inGame: false };
    return slip(explainWrongMove(move), win);
  }
  const fen = back.fen();
  // The engine's line is sometimes only one move long.
  const bestUci = pv[1] ?? (await search(fen, answered)).bestUci;
  return { holds: true, why: [], win, reply, next: { fen, history: answered, bestUci, win } };
}
