import { Chess } from 'chess.js';
import { moveAccuracy } from './accuracy';
import { classifyMove, moverOf, sideToMove, type MistakeKind } from './classify';
import { reachedWinning } from './conversion';
import { toCentipawns, winPercent, type Color, type Eval } from './eval';
import { readClocks, type Game, type GameResult, type TimeClass } from './game';
import type { PositionAnalysis } from './mistakes';
import { detectMotifs, renewMotifs, type Motif } from './motifs';
import { moveTimes, parseTimeControl } from './move-times';
import { openingFamily, pgnSans } from './opening';
import { gamePhase, type Phase } from './phase';

/*
 * One analyzed game, reduced to facts about each move of BOTH players (decision D-111).
 *
 * The engine already scored every position of the game, so the opponent's moves can be
 * judged exactly like the player's. That gives the "you against your opponents"
 * comparison real data without asking any server for other people's games.
 */

export type Piece = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king';
export const PIECES: readonly Piece[] = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];

export interface MoveFact {
  /** True for the player's move, false for the opponent's. */
  mine: boolean;
  phase: Phase;
  piece: Piece;
  /** 0 to 100, by Lichess's per-move formula (accuracy.ts). */
  accuracy: number;
  /** A blunder, mistake or missed win by the same rule as the Mistakes page. */
  error: boolean;
  /** An error that was a blunder or a missed win. */
  serious: boolean;
  /** The same verdict in full, null for a fine move. */
  kind: MistakeKind | null;
  /** Win chance the mover lost with an error, 0 for a fine move. */
  drop: number;
  /** Did the mover have a forced mate before the move? */
  hadMate: boolean;
  /** The tactics in an error (see errorTactics). Empty for a fine move or an untagged game. */
  motifs: readonly Motif[];
  /**
   * Set when the move before was the other side's error: did this move keep what the
   * error gave away? Null when there was nothing to punish.
   */
  tookChance: boolean | null;
  /**
   * Set when this move was an error: did the other side's reply give the gain back? Null
   * for a fine move, and for an error on the last move of the game.
   */
  gotAway: boolean | null;
  /** The mover's win chance (0 to 100) before the move. */
  winBefore: number;
  /** The mover's pieces minus the other side's before the move, in pawns. */
  material: number;
  /** Is any queen still on the board before the move? */
  queens: boolean;
  /** Seconds on the mover's clock when their turn began (D-271), null when unknown. */
  clockBefore: number | null;
  /** Seconds left on the mover's clock after the move, null when unknown. */
  clock: number | null;
  /** That clock as a share (0 to 100) of the starting time. */
  clockShare: number | null;
  /** Seconds spent on the move, null when unknown. */
  spent: number | null;
}

export type Ending = 'checkmate' | 'resignation' | 'time' | 'abandoned' | 'draw';
export type Castling = 'kingside' | 'queenside' | 'none';

export interface GameFacts {
  id: string;
  playedAt: number;
  timeClass: TimeClass;
  depth: number;
  color: Color;
  result: GameResult;
  playerRating: number | null;
  opponentRating: number | null;
  ending: Ending | null;
  castling: Castling;
  opponentCastling: Castling;
  /** The opening family, like "Sicilian Defense". */
  opening: string | null;
  /** Did each side have a winning position (80% win chance) at any point? */
  iWasWinning: boolean;
  theyWereWinning: boolean;
  moves: MoveFact[];
  /** Are the tactics of both players' errors known? Working them out is slow (D-250). */
  tagged: boolean;
}

/** The tactics in each error of a game, both players', by ply. */
export type ErrorTactics = Record<number, Motif[]>;

/** A reply that gives back less than this much win chance still counts as taking a chance. */
export const CHANCE_KEPT_DROP = 10;

const SAN = /^([KQRBN])?([a-h])?([1-8])?x?([a-h][1-8])(?:=([QRBN]))?[+#]?/;
const PIECE_OF: Record<string, Piece> = {
  P: 'pawn',
  N: 'knight',
  B: 'bishop',
  R: 'rook',
  Q: 'queen',
  K: 'king',
};

export function pieceOfSan(san: string): Piece {
  if (san.startsWith('O-O')) return 'king';
  return PIECE_OF[SAN.exec(san)?.[1] ?? 'P']!;
}

/** The letter on one square of a FEN or position key ("N", "p"), or null when empty. */
function pieceAt(fen: string, square: string): string | null {
  const row = fen.split(' ')[0]!.split('/')[8 - Number(square[1])] ?? '';
  let file = square.charCodeAt(0) - 97;
  for (const ch of row) {
    const empty = Number(ch);
    if (empty) {
      if (file < empty) return null;
      file -= empty;
    } else if (file === 0) return ch;
    else file--;
  }
  return null;
}

/**
 * Is `san` the same move as the engine's `uci` in this position? No replay is needed:
 * SAN names the piece and the target, and adds the from-square's file or rank whenever
 * two pieces could go there. So if those parts agree with a legal move, it is that move.
 */
export function isSameMove(san: string, uci: string, fen: string): boolean {
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const mover = pieceAt(fen, from)?.toUpperCase();
  if (san.startsWith('O-O')) {
    const target = san.startsWith('O-O-O') ? 'c' : 'g';
    return mover === 'K' && from[0] === 'e' && to === `${target}${from[1]}`;
  }
  const m = SAN.exec(san);
  if (!m) return false;
  const [, piece = 'P', file, rank, target, promotion] = m;
  if (piece !== mover || target !== to) return false;
  if (file && file !== from[0]) return false;
  if (rank && rank !== from[1]) return false;
  // A pawn that doesn't capture stays on its file; SAN leaves the file out.
  if (piece === 'P' && !file && from[0] !== to[0]) return false;
  return (promotion?.toLowerCase() ?? '') === (uci[4] ?? '');
}

const POINTS: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

/** White's material minus Black's, in pawns, from the board part of a FEN or key. */
export function materialBalance(fen: string): number {
  let out = 0;
  for (const ch of fen.split(' ')[0]!) {
    const value = POINTS[ch.toLowerCase()];
    if (value) out += ch === ch.toLowerCase() ? -value : value;
  }
  return out;
}

function castlingOf(sans: readonly string[]): Castling {
  // "O-O-O" starts with "O-O" too, so the long one is asked first.
  if (sans.some((s) => s.startsWith('O-O-O'))) return 'queenside';
  return sans.some((s) => s.startsWith('O-O')) ? 'kingside' : 'none';
}

/** How the game ended, from Chess.com's Termination tag ("X won on time"). */
export function gameEnding(pgn: string, result: GameResult): Ending | null {
  if (result === 'draw') return 'draw';
  const text = /\[Termination "([^"]*)"\]/.exec(pgn)?.[1];
  // The tag starts with a username, so only the words after "won" count.
  const how = / won (.*)$/.exec(text ?? '')?.[1];
  if (!how) return null;
  if (how.includes('checkmate')) return 'checkmate';
  if (how.includes('resignation')) return 'resignation';
  if (how.includes('abandoned')) return 'abandoned';
  if (how.includes('time')) return 'time';
  return null;
}

/**
 * Names the tactics in every error of both players, with the same rules as the Mistakes page
 * (`detectMotifs`), so that "you leave pieces hanging" can be compared with the opponents
 * (D-250). It replays engine lines with chess.js, a few milliseconds per error, so the
 * caller keeps the result.
 *
 * `old` are the tactics of the same errors by the rules before D-500. Bringing them up to date
 * is much less work than finding them again.
 */
export function errorTactics(
  facts: GameFacts,
  pgn: string,
  positions: readonly PositionAnalysis[],
  keys: readonly string[],
  old: ErrorTactics | null = null,
): ErrorTactics {
  const out: ErrorTactics = {};
  const sans = pgnSans(pgn);
  facts.moves.forEach((m, ply) => {
    if (!m.error) return;
    const fenBefore = `${keys[ply]} 0 1`;
    const previous = ply > 0 ? { fen: `${keys[ply - 1]} 0 1`, san: sans[ply - 1]! } : null;
    try {
      const move = new Chess(fenBefore).move(sans[ply]!);
      const before = positions[ply]!;
      const after = positions[ply + 1]!;
      const playedUci = move.from + move.to + (move.promotion ?? '');
      if (old?.[ply]) {
        const lines = { refutationLine: after.pv, bestLine: before.pv };
        out[ply] = renewMotifs({ fenBefore, playedUci, ...lines, motifs: old[ply] }, previous);
        return;
      }
      out[ply] = detectMotifs({
        fenBefore,
        playedUci,
        mover: sideToMove(fenBefore),
        evalBefore: before.eval,
        evalAfter: after.eval,
        refutationUci: after.bestUci,
        refutationLine: after.pv,
        bestLine: before.pv,
        missedWin: m.kind === 'missed_win',
        previous,
      });
    } catch {
      // A position chess.js refuses: no proof, no label.
      out[ply] = [];
    }
  });
  return out;
}

function whiteWin(e: Eval, mover: Color): number {
  // Mate 0: the side to move is checkmated.
  if (e.mate === 0) return mover === 'white' ? 0 : 100;
  return winPercent(toCentipawns(e));
}

/**
 * Reads the facts of one game. `keys` are the position keys before every ply (saved by
 * the analysis). Returns null when the moves, the positions and the keys don't line up,
 * because then a number could be put on the wrong move. `tactics` are the saved tactics of
 * the errors, when they are known.
 */
export function gameFacts(
  game: Game,
  analysis: { depth: number; positions: PositionAnalysis[] },
  keys: readonly string[],
  tactics: ErrorTactics | null = null,
): GameFacts | null {
  const { positions } = analysis;
  const sans = pgnSans(game.pgn);
  if (!sans.length || positions.length !== sans.length + 1 || keys.length !== sans.length)
    return null;

  const read = readClocks(game.pgn);
  const clocks = !read.problem && read.byPly.length === sans.length ? read.byPly : [];
  const base = parseTimeControl(game.timeControl)?.base ?? 0;
  const times = moveTimes(
    sans.map((_, ply) => ({ clockSeconds: clocks[ply] ?? null })),
    game.timeControl,
  );
  const first = sideToMove(keys[0]!);
  const wins = positions.map((p, ply) => whiteWin(p.eval, moverOf(ply, first)));

  const moves: MoveFact[] = [];
  let previousWasError = false;
  sans.forEach((san, ply) => {
    const mover = moverOf(ply, first);
    const before = mover === 'white' ? wins[ply]! : 100 - wins[ply]!;
    const after = mover === 'white' ? wins[ply + 1]! : 100 - wins[ply + 1]!;
    const best = positions[ply]!.bestUci;
    const found =
      best === null
        ? null
        : classifyMove({
            ply,
            mover,
            evalBefore: positions[ply]!.eval,
            evalAfter: positions[ply + 1]!.eval,
            playedUci: isSameMove(san, best, keys[ply]!) ? best : 'other',
            bestUci: best,
          });
    const error = found !== null;
    // Without a time control in seconds (daily games) the clock says nothing useful.
    const clock = base > 0 ? times[ply]!.left : null;
    const tookChance = previousWasError ? before - after < CHANCE_KEPT_DROP : null;
    if (previousWasError) moves[ply - 1]!.gotAway = !tookChance;
    const balance = materialBalance(keys[ply]!);
    moves.push({
      mine: mover === game.color,
      phase: gamePhase(keys[ply]!, ply),
      piece: pieceOfSan(san),
      accuracy: moveAccuracy(before, after),
      error,
      serious: found !== null && found.kind !== 'mistake',
      kind: found?.kind ?? null,
      drop: found?.drop ?? 0,
      hadMate: (positions[ply]!.eval.mate ?? 0) * (mover === 'white' ? 1 : -1) > 0,
      motifs: tactics?.[ply] ?? [],
      tookChance,
      gotAway: null,
      winBefore: before,
      material: mover === 'white' ? balance : -balance,
      queens: /q/i.test(keys[ply]!.split(' ')[0]!),
      clockBefore: base > 0 ? times[ply]!.before : null,
      clock,
      clockShare: clock === null ? null : Math.min(100, (clock / base) * 100),
      spent: times[ply]!.spent,
    });
    previousWasError = error;
  });

  const sansOf = (mine: boolean) =>
    sans.filter((_, ply) => (moverOf(ply, first) === game.color) === mine);
  return {
    id: game.id,
    playedAt: game.playedAt,
    timeClass: game.timeClass,
    depth: analysis.depth,
    color: game.color,
    result: game.result,
    playerRating: game.playerRating,
    opponentRating: game.opponentRating,
    ending: gameEnding(game.pgn, game.result),
    castling: castlingOf(sansOf(true)),
    opponentCastling: castlingOf(sansOf(false)),
    opening: openingFamily(game.pgn),
    iWasWinning: reachedWinning(positions, game.color, first),
    theyWereWinning: reachedWinning(positions, game.color === 'white' ? 'black' : 'white', first),
    moves,
    tagged: tactics !== null,
  };
}
