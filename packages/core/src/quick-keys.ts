import { pgnSans } from './opening';

/*
 * The position keys of a whole game, read straight from its moves (D-632, learn note 130).
 *
 * To understand "Nf3", chess.js lists every legal move and looks for the one that is written
 * "Nf3". That is right for a puzzle. In a game that was played the moves are legal already, and
 * the only question is which knight went to f3. So this looks back from the target square for a
 * piece that can come from there, which is about 30 times faster. With thousands of games that
 * is the difference between half a minute and a second.
 *
 * It must give the same keys as `positionKey(chess.fen())`, letter by letter, because the keys
 * of analyzed games come from there. What it doesn't understand it leaves to chess.js.
 */

/** Row by row as in a FEN: 0 is a8, 63 is h1. Capitals are White, "." is an empty square. */
type Board = string[];
type Step = readonly [down: number, right: number];

const START = 'rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR';
/** The right to castle that is lost when something moves from or to a corner. */
const CORNERS: Record<number, string> = { 0: 'q', 7: 'k', 56: 'Q', 63: 'K' };

const STRAIGHT: Step[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const DIAGONAL: Step[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const AROUND = [...STRAIGHT, ...DIAGONAL];
const JUMPS: Step[] = [
  [1, 2],
  [1, -2],
  [-1, 2],
  [-1, -2],
  [2, 1],
  [2, -1],
  [-2, 1],
  [-2, -1],
];
const STEPS: Record<string, Step[]> = { R: STRAIGHT, B: DIAGONAL, Q: AROUND, K: AROUND, N: JUMPS };

const PIECE_MOVE = /^([KQRBN])([a-h]?)([1-8]?)(x?)([a-h][1-8])[+#]?$/;
const PAWN_MOVE = /^(?:([a-h])x)?([a-h][1-8])(?:=([QRBN]))?[+#]?$/;
const CASTLES = /^O-O(-O)?[+#]?$/;

const squareOf = (name: string) => name.charCodeAt(0) - 97 + 8 * (56 - name.charCodeAt(1));
const nameOf = (square: number) => 'abcdefgh'[square & 7]! + (8 - (square >> 3));
const isWhite = (piece: string) => piece < 'a';

/** The squares from which this piece (not a pawn) reaches the square. */
function reachedFrom(board: Board, piece: string, square: number): number[] {
  const type = piece.toUpperCase();
  const found: number[] = [];
  for (const [down, right] of STEPS[type]!) {
    let row = (square >> 3) + down;
    let col = (square & 7) + right;
    while (row >= 0 && row < 8 && col >= 0 && col < 8) {
      const at = board[row * 8 + col]!;
      if (at === piece) found.push(row * 8 + col);
      if (at !== '.' || type === 'N' || type === 'K') break;
      row += down;
      col += right;
    }
  }
  return found;
}

function inCheck(board: Board, white: boolean): boolean {
  const king = board.indexOf(white ? 'K' : 'k');
  for (const piece of white ? 'nbrqk' : 'NBRQK')
    if (reachedFrom(board, piece, king).length) return true;
  const pawn = white ? 'p' : 'P';
  const ahead = white ? king - 8 : king + 8;
  return (
    ((king & 7) > 0 && board[ahead - 1] === pawn) || ((king & 7) < 7 && board[ahead + 1] === pawn)
  );
}

/** The board after a piece went from one square to another. */
function moved(board: Board, start: number, end: number): Board {
  const next = board.slice();
  next[end] = next[start]!;
  next[start] = '.';
  return next;
}

function rowText(board: Board, row: number): string {
  let text = '';
  let empty = 0;
  for (let i = row * 8; i < row * 8 + 8; i++) {
    if (board[i] === '.') empty++;
    else {
      text += (empty || '') + board[i]!;
      empty = 0;
    }
  }
  return text + (empty || '');
}

/** Where a move starts and ends, and the board after it. Null: it doesn't fit the board. */
type Played = { start: number; end: number; next: Board } | null;

function playPiece(board: Board, white: boolean, move: RegExpExecArray): Played {
  const [, type, file, rank, takes, target] = move;
  const end = squareOf(target!);
  const there = board[end]!;
  if ((there !== '.') !== !!takes || (takes && isWhite(there) === white)) return null;
  const fits = reachedFrom(board, white ? type! : type!.toLowerCase(), end)
    .filter((start) => (!file || nameOf(start)[0] === file) && (!rank || nameOf(start)[1] === rank))
    .map((start) => ({ start, end, next: moved(board, start, end) }))
    // Two knights can seem to reach f3 when one of them is pinned: only the other one may move.
    .filter((played) => !inCheck(played.next, white));
  return fits.length === 1 ? fits[0]! : null;
}

function playPawn(board: Board, white: boolean, move: RegExpExecArray, passing: string): Played {
  const [, file, target, promoted] = move;
  const forward = white ? -8 : 8;
  const end = squareOf(target!);
  let start = end - forward;
  let passed: number | null = null;
  if (file) {
    start += file.charCodeAt(0) - target!.charCodeAt(0);
    if (Math.abs((start & 7) - (end & 7)) !== 1) return null;
    if (board[end] === '.') passed = end - forward;
    if (passed === null ? isWhite(board[end]!) === white : target !== passing) return null;
  } else {
    if (board[end] !== '.') return null;
    if (board[start] === '.' && start >> 3 === (white ? 5 : 2)) start -= forward;
  }
  if (board[start] !== (white ? 'P' : 'p')) return null;
  if ((end >> 3 === (white ? 0 : 7)) !== !!promoted) return null;
  const next = moved(board, start, end);
  if (passed !== null) next[passed] = '.';
  if (promoted) next[end] = white ? promoted : promoted.toLowerCase();
  return inCheck(next, white) ? null : { start, end, next };
}

function castle(board: Board, white: boolean, long: boolean, rights: string): Played {
  const start = white ? 60 : 4;
  const end = long ? start - 2 : start + 2;
  const rook = long ? start - 4 : start + 3;
  const middle = (start + end) / 2;
  const right = long ? 'Q' : 'K';
  if (!rights.includes(white ? right : right.toLowerCase())) return null;
  for (let i = Math.min(start, rook) + 1; i < Math.max(start, rook); i++)
    if (board[i] !== '.') return null;
  if (inCheck(board, white) || inCheck(moved(board, start, middle), white)) return null;
  const next = moved(moved(board, start, end), rook, middle);
  return inCheck(next, white) ? null : { start, end, next };
}

/** The square a pawn just jumped over, when it can be taken there, else "-". */
function passingSquare(board: Board, white: boolean, start: number, end: number): string {
  if (Math.abs(end - start) !== 16 || board[end] !== (white ? 'P' : 'p')) return '-';
  const over = (start + end) / 2;
  for (const beside of [end - 1, end + 1]) {
    if (beside >> 3 !== end >> 3 || board[beside] !== (white ? 'p' : 'P')) continue;
    const next = moved(board, beside, over);
    next[end] = '.';
    if (!inCheck(next, !white)) return nameOf(over);
  }
  return '-';
}

/**
 * The key of the position before each move of a game. Null when this reader isn't sure: the
 * game starts from a set-up position, or a move doesn't fit the board.
 */
export function quickKeys(pgn: string): string[] | null {
  if (/^\s*\[(FEN|SetUp)\s/m.test(pgn)) return null;
  let board: Board = [...START];
  const rows = [0, 1, 2, 3, 4, 5, 6, 7].map((row) => rowText(board, row));
  let rights = 'KQkq';
  let passing = '-';
  let white = true;
  const keys: string[] = [];
  for (const san of pgnSans(pgn)) {
    keys.push(`${rows.join('/')} ${white ? 'w' : 'b'} ${rights || '-'} ${passing}`);
    let move: RegExpExecArray | null;
    let played: Played = null;
    if ((move = PIECE_MOVE.exec(san))) played = playPiece(board, white, move);
    else if ((move = PAWN_MOVE.exec(san))) played = playPawn(board, white, move, passing);
    else if ((move = CASTLES.exec(san))) played = castle(board, white, !!move[1], rights);
    if (!played) return null;
    const { start, end, next } = played;
    if (board[start] === 'K') rights = rights.replace(/[KQ]/g, '');
    if (board[start] === 'k') rights = rights.replace(/[kq]/g, '');
    rights = rights.replace(CORNERS[start] ?? '', '').replace(CORNERS[end] ?? '', '');
    passing = passingSquare(next, white, start, end);
    board = next;
    for (const row of new Set([start >> 3, end >> 3])) rows[row] = rowText(board, row);
    white = !white;
  }
  return keys;
}
