import { Chess } from 'chess.js';
import type { Color } from './eval';

/** One move of a game, with everything later steps need. */
export interface GamePly {
  ply: number;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  /** Seconds left on the mover's clock after the move, if the PGN has clocks. */
  clockSeconds: number | null;
}

export type GameResult = 'win' | 'loss' | 'draw';

/** A game as stored in the browser, from the importing player's point of view. */
export interface Game {
  /** "chesscom:<platform id>". Unique across platforms. */
  id: string;
  platform: 'chesscom';
  platformGameId: string;
  /** The Chess.com username the game was imported for (lowercase). */
  account: string;
  url: string;
  pgn: string;
  playedAt: number;
  timeClass: TimeClass;
  /** Raw time control string, like "600" or "180+2". */
  timeControl: string;
  color: Color;
  result: GameResult;
  opponent: string;
  playerRating: number | null;
  opponentRating: number | null;
  openingEco: string | null;
}

export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily';

const CLOCK_RE = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/g;

/** Reads every "[%clk h:mm:ss]" comment in order, as seconds. One per ply. */
export function parseClocks(pgn: string): number[] {
  const out: number[] = [];
  for (const m of pgn.matchAll(CLOCK_RE)) {
    out.push(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
  }
  return out;
}

/**
 * Replays a PGN with chess.js and returns one entry per ply.
 * Throws if the PGN is not valid chess (for example a Chess960 game).
 */
export function pliesFromPgn(pgn: string): GamePly[] {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const moves = chess.history({ verbose: true });
  const clocks = parseClocks(pgn);

  return moves.map((m, i) => ({
    ply: i,
    san: m.san,
    uci: m.from + m.to + (m.promotion ?? ''),
    fenBefore: m.before,
    fenAfter: m.after,
    clockSeconds: clocks.length === moves.length ? (clocks[i] ?? null) : null,
  }));
}
