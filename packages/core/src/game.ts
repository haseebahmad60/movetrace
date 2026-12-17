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

const toSeconds = (m: RegExpMatchArray) => Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);

/**
 * Reads every "[%clk h:mm:ss]" comment in order, as seconds. Only the readings found:
 * a move without a comment leaves no gap, so the indexes stop matching the plies.
 * Use readClocks when a reading has to be matched to its move.
 */
export function parseClocks(pgn: string): number[] {
  return [...pgn.matchAll(CLOCK_RE)].map(toSeconds);
}

/** Why a PGN's clock readings can't be matched to their moves. */
export type ClockProblem =
  /** A move number disagrees with the moves counted so far. */
  | 'move-numbers'
  /** One move has two different clock readings. */
  | 'two-readings'
  /** A clock comment comes before the first move, so it belongs to no move. */
  | 'before-first-move';

export interface ClockReadings {
  /**
   * One entry per ply of the main line: seconds left on the mover's clock after that
   * move, or null when the move has no clock comment. 0 is a real reading (flagged).
   */
  byPly: (number | null)[];
  /** Who made ply 0: Black when the movetext starts with "1..." (a set-up position). */
  firstMover: Color;
  /** Null when every reading sits on a known move; otherwise why they can't be trusted. */
  problem: ClockProblem | null;
}

const RESULT = /^(1-0|0-1|1\/2-1\/2|\*)$/;
const MOVE_NUMBER = /^(\d+)(\.+)$/;

/**
 * Reads the clock of every ply, keeping each reading on its own move (decision D-072).
 *
 * Walks the movetext token by token: tag pairs, variations in parentheses, NAGs ($1)
 * and results are skipped; every other token is a move. A comment, in braces or after a
 * semicolon, belongs to the move just before it, so a move without a clock comment gets
 * null and every later reading stays on its own move. Several comments on one move are
 * fine, as long as they don't give two different clocks. Move numbers are checked
 * against the moves counted ("12." is White's 12th move, "12..." Black's), so a reading
 * is never put on the wrong player's move.
 */
export function readClocks(pgn: string): ClockReadings {
  const byPly: (number | null)[] = [];
  let firstMover: Color = 'white';
  let problem: ClockProblem | null = null;
  let depth = 0;

  const comment = (text: string) => {
    if (depth > 0) return;
    for (const m of text.matchAll(CLOCK_RE)) {
      const seconds = toSeconds(m);
      if (!byPly.length) problem ??= 'before-first-move';
      else if (byPly[byPly.length - 1] === null) byPly[byPly.length - 1] = seconds;
      else if (byPly[byPly.length - 1] !== seconds) problem ??= 'two-readings';
    }
  };
  /** The ply a move number says comes next, counted from White's first move. */
  const numberCheck = (n: number, dots: string) => {
    const black = dots.length >= 3;
    if (!byPly.length && black) firstMover = 'black';
    const expected = (n - 1) * 2 + (black ? 1 : 0) - (firstMover === 'black' ? 1 : 0);
    // "12." must come right before White's move; "12..." may repeat after a comment.
    if (expected !== byPly.length) problem ??= 'move-numbers';
  };

  let i = 0;
  while (i < pgn.length) {
    const c = pgn[i]!;
    if (c === '{') {
      const end = pgn.indexOf('}', i + 1);
      const stop = end === -1 ? pgn.length : end;
      comment(pgn.slice(i + 1, stop));
      i = stop + 1;
    } else if (c === ';') {
      const end = pgn.indexOf('\n', i + 1);
      const stop = end === -1 ? pgn.length : end;
      comment(pgn.slice(i + 1, stop));
      i = stop + 1;
    } else if (c === '[' && depth === 0) {
      // A tag pair; its value may hold "]" inside quotes.
      let j = i + 1;
      let quoted = false;
      for (; j < pgn.length; j++) {
        if (pgn[j] === '\\' && quoted) j++;
        else if (pgn[j] === '"') quoted = !quoted;
        else if (pgn[j] === ']' && !quoted) break;
      }
      i = j + 1;
    } else if (c === '(') {
      depth++;
      i++;
    } else if (c === ')') {
      depth = Math.max(0, depth - 1);
      i++;
    } else if (/\s/.test(c)) {
      i++;
    } else {
      let j = i;
      while (j < pgn.length && !/[\s{};()[\]]/.test(pgn[j]!)) j++;
      const token = pgn.slice(i, j);
      i = j;
      if (depth > 0 || token.startsWith('$') || RESULT.test(token)) continue;
      // "12." or "12..." alone, or glued to the move ("12.e4").
      const glued = /^(\d+)(\.+)([^.].*)$/.exec(token);
      const num = MOVE_NUMBER.exec(token) ?? glued;
      if (num) numberCheck(Number(num[1]), num[2]!);
      if (!num || glued) byPly.push(null);
    }
  }
  return { byPly, firstMover, problem };
}

/**
 * Replays a PGN with chess.js and returns one entry per ply.
 * Throws if the PGN is not valid chess (for example a Chess960 game).
 */
export function pliesFromPgn(pgn: string): GamePly[] {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const moves = chess.history({ verbose: true });
  const clocks = readClocks(pgn);
  // Readings only when they line up with the moves chess.js found (D-072). A move
  // without a comment gets null; it no longer blanks the whole game's clocks.
  const aligned = clocks.problem === null && clocks.byPly.length === moves.length;

  return moves.map((m, i) => ({
    ply: i,
    san: m.san,
    uci: m.from + m.to + (m.promotion ?? ''),
    fenBefore: m.before,
    fenAfter: m.after,
    clockSeconds: aligned ? (clocks.byPly[i] ?? null) : null,
  }));
}
