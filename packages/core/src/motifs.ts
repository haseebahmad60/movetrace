import { Chess, type Square } from 'chess.js';
import { forColor, type Color, type Eval } from './eval';
import { lineMotifs, type LineMotif } from './tactics';

export type Motif = 'hanging_piece' | 'fork' | 'missed_mate' | 'back_rank' | LineMotif;

/** Every motif, in the order they are shown. The server's tag list matches this. */
export const MOTIFS: readonly Motif[] = [
  'hanging_piece',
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
  /** True for a missed win: the tactic in the best line is what the player missed. */
  missedWin?: boolean;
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
 * on its own function. They are heuristics: good enough to group mistakes, not perfect.
 */
export function detectMotifs(input: MotifInput): Motif[] {
  const motifs: Motif[] = [];
  if (isMissedMate(input)) motifs.push('missed_mate');

  if (input.refutationUci) {
    const chess = new Chess(input.fenBefore);
    playUci(chess, input.playedUci);
    const afterMistake = chess.fen();
    if (isHangingPiece(afterMistake, input.refutationUci, input.mover)) {
      motifs.push('hanging_piece');
    }
    if (isFork(afterMistake, input.refutationUci, input.mover)) motifs.push('fork');
    if (isBackRank(afterMistake, input)) motifs.push('back_rank');
    // Line tactics need the whole line as proof (tactics.ts).
    if (input.refutationLine?.[0] === input.refutationUci)
      motifs.push(...lineMotifs(afterMistake, input.refutationLine));
  }
  // For a missed win, the tactic the player could have played.
  if (input.missedWin && input.bestLine?.length) {
    for (const m of lineMotifs(input.fenBefore, input.bestLine))
      if (!motifs.includes(m)) motifs.push(m);
  }
  return motifs;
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
 * undefended, or worth more than the piece that takes it.
 */
export function isHangingPiece(fenAfterMistake: string, refutationUci: string, mover: Color) {
  const chess = new Chess(fenAfterMistake);
  const target = refutationUci.slice(2, 4) as Square;
  const victim = chess.get(target);
  const attacker = chess.get(refutationUci.slice(0, 2) as Square);
  if (!victim || !attacker || victim.color !== toChessColor(mover)) return false;
  if (victim.type === 'p') return false;

  const defended = chess.attackers(target, toChessColor(mover)).length > 0;
  return !defended || PIECE_VALUE[victim.type]! > PIECE_VALUE[attacker.type]!;
}

/**
 * After the opponent's best reply, the piece that moved attacks two or more of our
 * pieces that are each worth more than it (or the king). Pawn forks count.
 */
export function isFork(fenAfterMistake: string, refutationUci: string, mover: Color): boolean {
  const chess = new Chess(fenAfterMistake);
  const move = playUci(chess, refutationUci);
  const forker = chess.get(move.to);
  if (!forker) return false;
  const forkerValue = PIECE_VALUE[forker.type]!;
  const us = toChessColor(mover);

  let targets = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== us) continue;
      const worthIt = sq.type === 'k' || PIECE_VALUE[sq.type]! > forkerValue;
      if (worthIt && chess.attackers(sq.square, forker.color).includes(move.to)) targets++;
    }
  }
  return targets >= 2;
}

/**
 * After the mistake the opponent has a quick mate (3 moves or less), our king sits on
 * its back rank, and the opponent's best reply is a rook or queen landing on that rank.
 */
export function isBackRank(fenAfterMistake: string, input: MotifInput): boolean {
  const { evalAfter, mover, refutationUci } = input;
  if (!refutationUci || evalAfter.mate === undefined) return false;
  const mateForOpponent = -forColor(evalAfter.mate, mover);
  if (mateForOpponent <= 0 || mateForOpponent > 3) return false;

  const chess = new Chess(fenAfterMistake);
  const backRank = mover === 'white' ? '1' : '8';
  const kingSquare = chess
    .board()
    .flat()
    .find((sq) => sq?.type === 'k' && sq.color === toChessColor(mover))?.square;
  if (!kingSquare || kingSquare[1] !== backRank) return false;

  const piece = chess.get(refutationUci.slice(0, 2) as Square);
  const lands = refutationUci[3] === backRank;
  return !!piece && (piece.type === 'r' || piece.type === 'q') && lands;
}
