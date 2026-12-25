import { Chess, type Square } from 'chess.js';
import { forColor, type Color, type Eval } from './eval';
import {
  heldGains,
  lineMotifs,
  lineOutcome,
  moveGain,
  VALUE,
  works,
  type LineMotif,
} from './tactics';

export type Motif =
  'hanging_piece' | 'free_piece' | 'fork' | 'missed_mate' | 'back_rank' | LineMotif;

/** Every motif, in the order they are shown. The server's tag list matches this. */
export const MOTIFS: readonly Motif[] = [
  'hanging_piece',
  'free_piece',
  'fork',
  'missed_mate',
  'back_rank',
  'pin',
  'skewer',
  'discovered_attack',
  'removing_the_defender',
  'deflection',
];

/** Plain names for the UI. */
export const MOTIF_LABEL: Record<Motif, string> = {
  hanging_piece: 'Hanging piece',
  free_piece: 'Missed free piece',
  fork: 'Fork',
  missed_mate: 'Missed mate',
  back_rank: 'Back rank',
  pin: 'Pin',
  skewer: 'Skewer',
  discovered_attack: 'Discovered attack',
  removing_the_defender: 'Removing the defender',
  deflection: 'Deflection',
};

export const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export interface MotifInput {
  /** Position before the mistake. */
  fenBefore: string;
  playedUci: string;
  mover: Color;
  evalBefore: Eval;
  evalAfter: Eval;
  /**
   * The opponent's best reply after the mistake, in UCI (the engine's best move in the
   * position after the played move). This is "how the mistake gets punished".
   */
  refutationUci: string | null;
  /** The engine's whole line after the mistake (starting with refutationUci), if known. */
  refutationLine?: string[];
  /** The engine's line from the position before the mistake (starting with the best move). */
  bestLine?: string[];
  /** The move before the mistake, to tell a free piece from one that is only taken back. */
  previous?: PreviousPly | null;
  /** True for a missed win: the tactic in the best line is what the player missed. */
  missedWin?: boolean;
}

/** The opponent's move just before a mistake: the position it was played in, and its SAN. */
export interface PreviousPly {
  fen: string;
  san: string;
}

function toChessColor(c: Color): 'w' | 'b' {
  return c === 'white' ? 'w' : 'b';
}

function playUci(chess: Chess, uci: string) {
  return chess.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length > 4 ? uci[4] : undefined,
  });
}

/**
 * Finds the tactical motifs behind a mistake. Each check is a simple rule, explained
 * on its own function. Since D-065 every label except "missed mate" needs the engine's
 * line as proof, not just the shape on the board: fewer labels, but correct ones.
 */
export function detectMotifs(input: MotifInput): Motif[] {
  const motifs: Motif[] = [];
  if (isMissedMate(input)) motifs.push('missed_mate');
  else if (isFreePiece(input)) motifs.push('free_piece');

  if (input.refutationUci) {
    const chess = new Chess(input.fenBefore);
    playUci(chess, input.playedUci);
    const afterMistake = chess.fen();
    const line =
      input.refutationLine?.[0] === input.refutationUci ? input.refutationLine : undefined;
    const paid = moveGain(input.fenBefore, input.playedUci);
    if (isHangingPiece(afterMistake, input.refutationUci, input.mover, line, paid)) {
      motifs.push('hanging_piece');
    }
    if (isFork(afterMistake, input.refutationUci, input.mover, line)) motifs.push('fork');
    if (isBackRank(afterMistake, input)) motifs.push('back_rank');
  }
  return [...new Set([...motifs, ...linesMotifs(input)])];
}

/**
 * The tactics in a mistake's engine lines (tactics.ts), each proven by its line:
 * - the refutation: the tactic the opponent plays to punish the move, and
 * - the best line: the tactic the player could have played instead (D-079; before, only
 *   for missed wins). A best line only names a tactic that wins material or mates.
 * Tactics may start on the line's first, second or third attacker move, so a quiet move
 * that sets up a fork or pin is named too.
 */
export function linesMotifs(input: {
  fenBefore: string;
  playedUci: string;
  refutationUci?: string | null;
  refutationLine?: string[];
  bestLine?: string[];
}): LineMotif[] {
  const out: LineMotif[] = [];
  const line = input.refutationLine;
  if (line?.length && (input.refutationUci == null || line[0] === input.refutationUci)) {
    const chess = new Chess(input.fenBefore);
    try {
      playUci(chess, input.playedUci);
      out.push(...lineMotifs(chess.fen(), line));
    } catch {
      // The played move doesn't fit the position: no proof, no label.
    }
  }
  if (input.bestLine?.length) out.push(...lineMotifs(input.fenBefore, input.bestLine));
  return [...new Set(out)];
}

/**
 * A stored mistake's motifs with the line tactics found again (database upgrade, D-079).
 * Labels that need the evals (missed mate, back rank) or the first reply (hanging piece)
 * are kept as they were; line tactics are only ever added.
 */
export function retagMotifs(m: {
  motifs: Motif[];
  fenBefore: string;
  playedUci: string;
  refutationLine?: string[];
  bestLine?: string[];
}): Motif[] {
  const found = new Set<Motif>([...m.motifs, ...linesMotifs(m)]);
  return MOTIFS.filter((x) => found.has(x));
}

/**
 * A stored mistake's labels, without "hanging piece" where the piece was only traded (D-500):
 * the rook took a rook (Rxc2) and was taken back (bxc2). Forks, pins and the rest stay, since
 * they can be what makes a trade go wrong. Without the engine's reply nothing changes.
 */
export function fairMotifs(m: {
  motifs: Motif[];
  fenBefore: string;
  playedUci: string;
  refutationLine?: string[];
}): Motif[] {
  const line = m.refutationLine;
  if (!line?.length || !m.motifs.includes('hanging_piece')) return m.motifs;
  const paid = moveGain(m.fenBefore, m.playedUci);
  if (!paid) return m.motifs;
  const chess = new Chess(m.fenBefore);
  const mover: Color = chess.turn() === 'w' ? 'white' : 'black';
  playUci(chess, m.playedUci);
  if (isHangingPiece(chess.fen(), line[0]!, mover, line, paid)) return m.motifs;
  return m.motifs.filter((x) => x !== 'hanging_piece');
}

/** What one capture must win for a "missed free piece": more than a pawn. */
const FREE_GAIN = 2;

/**
 * The best move simply took a piece and kept it, and the player played something else
 * (D-502): the other side of a hanging piece. Three things must hold:
 * - the engine's line never gives the piece back (heldGains),
 * - it is more than taking back: what the opponent took on that square a move ago counts,
 * - the played move didn't win as much by itself.
 * Without the engine's line there is no proof, and no label.
 */
export function isFreePiece({
  fenBefore,
  playedUci,
  bestLine,
  previous,
}: Pick<MotifInput, 'fenBefore' | 'playedUci' | 'bestLine' | 'previous'>): boolean {
  const best = bestLine?.[0];
  if (!best) return false;
  const chess = new Chess(fenBefore);
  const target = best.slice(2, 4) as Square;
  const victim = chess.get(target);
  if (!victim || victim.type === 'p') return false;
  // Promoting is another idea than taking a piece that stands there.
  if (best.length > 4) return false;
  if (moveGain(fenBefore, best) - moveGain(fenBefore, playedUci) < FREE_GAIN) return false;
  const kept = heldGains(fenBefore, bestLine)[0] ?? 0;
  return kept >= FREE_GAIN && kept - takenJustNow(target, previous) >= FREE_GAIN;
}

/** What the opponent's last move took on this square, in pawns. */
function takenJustNow(square: Square, previous?: PreviousPly | null): number {
  if (!previous?.san.includes('x') || !previous.san.includes(square)) return 0;
  const move = new Chess(previous.fen).move(previous.san);
  return move.to === square && move.captured ? VALUE[move.captured]! : 0;
}

/** Stored labels brought to today's rules: fairMotifs (D-500) and "missed free piece" (D-502). */
export function renewMotifs(
  m: Parameters<typeof fairMotifs>[0] & Pick<MotifInput, 'bestLine'>,
  previous: PreviousPly | null,
): Motif[] {
  const found = new Set(fairMotifs(m));
  if (!found.has('missed_mate') && isFreePiece({ ...m, previous })) found.add('free_piece');
  return MOTIFS.filter((x) => found.has(x));
}

/** The mover had a forced mate and played a move that no longer mates. */
export function isMissedMate({ evalBefore, evalAfter, mover }: MotifInput): boolean {
  const hadMate = evalBefore.mate !== undefined && forColor(evalBefore.mate, mover) > 0;
  const stillMate =
    evalAfter.mate !== undefined && (evalAfter.mate === 0 || forColor(evalAfter.mate, mover) > 0);
  return hadMate && !stillMate;
}

/**
 * The opponent's best reply captures one of our pieces (not a pawn) that was either
 * undefended, or worth more than the piece that takes it (D-065):
 * - With the engine's line (`line`, starting with the capture), the line must also keep
 *   the material: the capturer ends at least 2 points up, or mates. A "free" piece whose
 *   capture walks into a pin or a fork is not hanging.
 * - Without a line, only an undefended piece counts. A defended piece taken by a smaller
 *   one needs the line to show the trade really wins.
 * `paid` is what the mistake itself took. A rook that takes a rook and is taken back was
 * traded, not left hanging (D-500).
 */
export function isHangingPiece(
  fenAfterMistake: string,
  refutationUci: string,
  mover: Color,
  line?: string[],
  paid = 0,
) {
  const chess = new Chess(fenAfterMistake);
  const target = refutationUci.slice(2, 4) as Square;
  const victim = chess.get(target);
  const attacker = chess.get(refutationUci.slice(0, 2) as Square);
  if (!victim || !attacker || victim.color !== toChessColor(mover)) return false;
  if (victim.type === 'p') return false;

  const defended = chess.attackers(target, toChessColor(mover)).length > 0;
  if (!line) return !defended && PIECE_VALUE[victim.type]! - paid >= 2;
  if (defended && PIECE_VALUE[victim.type]! <= PIECE_VALUE[attacker.type]!) return false;
  const o = lineOutcome(fenAfterMistake, line);
  return o.mate || o.swing - paid >= 2;
}

/**
 * After the opponent's best reply, the piece that moved attacks two or more of our
 * pieces that are each worth more than it (or the king). Pawn forks count.
 * With the engine's line (D-065), one of the forked pieces must then be captured on its
 * square and the line must win material or mate. A fork that loses the forking piece,
 * or that the defender escapes, is not labeled.
 */
export function isFork(
  fenAfterMistake: string,
  refutationUci: string,
  mover: Color,
  line?: string[],
): boolean {
  const chess = new Chess(fenAfterMistake);
  const move = playUci(chess, refutationUci);
  const forker = chess.get(move.to);
  if (!forker) return false;
  const forkerValue = PIECE_VALUE[forker.type]!;
  const us = toChessColor(mover);

  const targets: { square: string; type: string }[] = [];
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== us) continue;
      const worthIt = sq.type === 'k' || PIECE_VALUE[sq.type]! > forkerValue;
      if (worthIt && chess.attackers(sq.square, forker.color).includes(move.to))
        targets.push({ square: sq.square, type: sq.type });
    }
  }
  if (targets.length < 2) return false;
  if (!line) return true;
  const o = lineOutcome(fenAfterMistake, line);
  return (
    works(o) &&
    o.captures.some(
      (c) => c.ply >= 2 && targets.some((t) => t.square === c.square && t.type === c.piece),
    )
  );
}

/**
 * A back-rank mate, read from the engine's mating line (D-065). All of these must hold:
 * 1. the engine says the opponent mates in 3 or less after the mistake,
 * 2. the refutation line (starting with the opponent's reply) is played out and really
 *    ends in checkmate,
 * 3. the mating move is a rook or queen landing on our back rank, with our king on it,
 * 4. at least one square in front of the king is taken by one of our own pieces: the
 *    king is shut in by its own army, which is what makes it a back-rank mate.
 * Without the line there is no proof, and no label.
 */
export function isBackRank(fenAfterMistake: string, input: MotifInput): boolean {
  const { evalAfter, mover, refutationUci } = input;
  const line = input.refutationLine;
  if (!refutationUci || evalAfter.mate === undefined || line?.[0] !== refutationUci) return false;
  const mateForOpponent = -forColor(evalAfter.mate, mover);
  if (mateForOpponent <= 0 || mateForOpponent > 3) return false;

  const chess = new Chess(fenAfterMistake);
  let last: ReturnType<typeof playUci> | null = null;
  for (const uci of line.slice(0, 2 * mateForOpponent)) {
    try {
      last = playUci(chess, uci);
    } catch {
      return false;
    }
    if (chess.isCheckmate()) break;
  }
  const us = toChessColor(mover);
  if (!last || !chess.isCheckmate() || chess.turn() !== us) return false;

  const backRank = mover === 'white' ? '1' : '8';
  if (last.to[1] !== backRank || (last.piece !== 'r' && last.piece !== 'q')) return false;
  const king = chess
    .board()
    .flat()
    .find((sq) => sq?.type === 'k' && sq.color === us)?.square;
  if (!king || king[1] !== backRank) return false;
  const forward = mover === 'white' ? 1 : -1;
  const file = king.charCodeAt(0);
  const rank = Number(king[1]) + forward;
  for (const f of [file - 1, file, file + 1]) {
    if (f < 97 || f > 104) continue;
    const piece = chess.get(`${String.fromCharCode(f)}${rank}` as Square);
    if (piece && piece.color === us) return true;
  }
  return false;
}
