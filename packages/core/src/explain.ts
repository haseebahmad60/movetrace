import { Chess } from 'chess.js';
import type { Color } from './eval';
import type { Mistake } from './mistakes';
import { MOTIF_LABEL, type Motif } from './motifs';
import { lineMotifs, lineOutcome, playUci, toC, type LineOutcome } from './tactics';

/*
 * Turns a stored mistake and its engine lines into a short, factual explanation
 * (decision D-040). Every sentence comes from the position or the engine's line:
 * what was captured, whether it was defended, how much material the line wins, whether
 * it ends in mate. Nothing is guessed. When the line wins no material, it says the
 * loss is positional instead of inventing a reason.
 */

const PIECE_NAME: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

/** One move of a line, ready to show and to step through on a board. */
export interface MoveStep {
  uci: string;
  san: string;
  /** Position after this move. */
  fen: string;
  /** Who played it. */
  color: Color;
  /** Move number as written in a score sheet: "12." or "12...". */
  label: string;
}

/** Plays a UCI line from `fen` and returns each move with its SAN and resulting position. */
export function lineSteps(fen: string, line: string[]): MoveStep[] {
  const chess = new Chess(fen);
  const out: MoveStep[] = [];
  for (const uci of line) {
    const fullMove = chess.moveNumber();
    const color: Color = chess.turn() === 'w' ? 'white' : 'black';
    const m = playUci(chess, uci);
    if (!m) break;
    out.push({
      uci,
      san: m.san,
      fen: chess.fen(),
      color,
      label: `${fullMove}${color === 'white' ? '.' : '...'}`,
    });
  }
  return out;
}

/** What one engine line does, measured on the board. */
export interface LineReport {
  steps: MoveStep[];
  outcome: LineOutcome;
  motifs: Motif[];
}

export interface Explanation {
  mover: Color;
  played: MoveStep | null;
  best: MoveStep | null;
  /** From the position after the played move: the opponent's best reply and what follows. */
  refutation: LineReport | null;
  /** From the position before the mistake: the best move and what follows. */
  bestLine: LineReport | null;
  /**
   * Facts, in reading order: what the engine says (win chances, its line, mate) and what
   * is measured on the board along that line (captures, material). Nothing interpreted.
   */
  sentences: string[];
  /**
   * Pattern names (fork, pin, back rank...) and what they mean. These are Movetrace's
   * reading of the engine line: each needs the line as proof (D-065), but naming a
   * pattern is still an interpretation, so it is shown apart from the facts.
   */
  patterns: string[];
}

/** One-line definitions, shown next to a motif the position actually shows. */
export const MOTIF_MEANING: Record<Motif, string> = {
  hanging_piece: 'a piece is left where it can be taken for free or for less.',
  fork: 'one piece attacks two valuable pieces at once.',
  missed_mate: 'there was a forced checkmate.',
  back_rank: 'the king is trapped on its back rank by its own pawns.',
  pin: "a piece can't move without exposing a bigger piece or the king behind it.",
  skewer: 'a big piece is attacked, and when it moves the piece behind it falls.',
  discovered_attack: 'a piece moves out of the way and uncovers an attack by the piece behind it.',
  removing_the_defender: 'the only defender is captured, so what it guarded falls.',
  deflection: 'a check or capture drags a defender away from what it was guarding.',
};

function report(fen: string, line: string[] | undefined): LineReport | null {
  if (!line?.length) return null;
  const steps = lineSteps(fen, line);
  if (!steps.length) return null;
  const legal = steps.map((s) => s.uci);
  return { steps, outcome: lineOutcome(fen, legal), motifs: lineMotifs(fen, legal) };
}

function points(n: number): string {
  return `${n} ${n === 1 ? 'point' : 'points'}`;
}

/** The opponent's best answer to a move, and what it takes. Read from the board only. */
function describeReply(played: MoveStep, reply: MoveStep): string {
  const mine = toC(played.color);
  const square = reply.uci.slice(2, 4) as never;
  const after = new Chess(played.fen);
  const victim = after.get(square);
  if (victim && victim.color === mine) {
    const defended = after.attackers(square, mine).length > 0;
    return `The best answer is ${reply.san}, taking your ${PIECE_NAME[victim.type]} on ${reply.uci.slice(2, 4)}${defended ? '' : ', which nothing defended'}.`;
  }
  if (reply.san.endsWith('+') || reply.san.endsWith('#'))
    return `The best answer is the check ${reply.san}.`;
  return `${reply.color === 'white' ? 'White' : 'Black'}'s best answer is ${reply.san}.`;
}

/** A wrong answer to a puzzle, with what the engine found after it. */
export interface WrongMove {
  /** The position before the move, and the move. */
  fen: string;
  uci: string;
  /** The engine's line from the position after the move, starting with the reply. */
  line: string[];
  /** The mover's win chance (0-100) with the best move, and after this one. */
  winBefore: number;
  winAfter: number;
  /** True when this is the mistake from the game itself. */
  inGame: boolean;
}

/**
 * Why a puzzle answer is wrong, in short sentences: facts from the engine's line only, as
 * in explainMistake. It never names the right move, because the player may still have
 * another try (D-084).
 */
export function explainWrongMove(w: WrongMove): string[] {
  const played = lineSteps(w.fen, [w.uci])[0];
  if (!played) return [];
  const out: string[] = [];
  if (w.inGame) out.push(`${played.san} is the move you played in the game.`);
  const after = new Chess(played.fen);
  if (after.isStalemate()) return [...out, `${played.san} is stalemate, so the game is a draw.`];
  const refutation = report(played.fen, w.line);
  if (refutation) {
    out.push(describeReply(played, refutation.steps[0]!));
    const { mate, swing } = refutation.outcome;
    if (mate) out.push("The engine's line ends in checkmate.");
    else if (swing >= 1)
      out.push(`You end up ${points(swing)} of material worse off in the engine's line.`);
  }
  const before = Math.round(w.winBefore);
  const now = Math.round(w.winAfter);
  // The game move was judged at a different depth, so its numbers wait for the explanation.
  if (!w.inGame && now < before) out.push(`Your winning chance goes from ${before}% to ${now}%.`);
  return out;
}

export function explainMistake(
  m: Pick<
    Mistake,
    | 'fenBefore'
    | 'playedUci'
    | 'bestUci'
    | 'winBefore'
    | 'winAfter'
    | 'kind'
    | 'motifs'
    | 'clockSeconds'
    | 'bestLine'
    | 'refutationLine'
  >,
): Explanation {
  const mover: Color = m.fenBefore.split(' ')[1] === 'b' ? 'black' : 'white';
  const played = lineSteps(m.fenBefore, [m.playedUci])[0] ?? null;
  const best = lineSteps(m.fenBefore, [m.bestUci])[0] ?? null;
  const refutation = played ? report(played.fen, m.refutationLine) : null;
  const bestLine = report(
    m.fenBefore,
    m.bestLine?.[0] === m.bestUci ? m.bestLine : best ? [m.bestUci] : undefined,
  );
  const sentences: string[] = [];
  const patterns: string[] = [];
  const wb = Math.round(m.winBefore);
  const wa = Math.round(m.winAfter);

  sentences.push(
    m.kind === 'missed_win'
      ? `You had a winning position (${wb}% winning chance) and ${played?.san ?? 'your move'} let it slip to ${wa}%.`
      : `${played?.san ?? 'Your move'} dropped your winning chance from ${wb}% to ${wa}%.`,
  );

  // What the opponent does about it.
  if (played && refutation) {
    sentences.push(describeReply(played, refutation.steps[0]!));
    const o = refutation.outcome;
    const n = refutation.steps.length;
    if (o.mate)
      sentences.push(
        `The engine's line ends in checkmate after ${Math.ceil(n / 2)} ${n <= 2 ? 'move' : 'moves'}.`,
      );
    else if (o.swing >= 1)
      sentences.push(
        `After your ${played.san}, you end up ${points(o.swing)} of material worse off in the engine's line (${n} half-moves).`,
      );
    else
      sentences.push(
        `After your ${played.san}, the engine's line wins no material. The damage is positional (piece activity, king safety or pawns), which the numbers show but this summary can't name.`,
      );
    // Motifs found on the reply (hanging piece, fork) and on the whole line.
    const shown = [
      ...m.motifs.filter((x) => x === 'hanging_piece' || x === 'fork'),
      ...refutation.motifs,
    ];
    for (const motif of new Set(shown))
      patterns.push(`${MOTIF_LABEL[motif]}: ${MOTIF_MEANING[motif]}`);
  } else if (played) {
    sentences.push(
      'The engine line for this mistake is not stored yet. Open it in a moment to see how it is punished.',
    );
  }

  // What was better.
  if (best) {
    // Named as "instead", so its line is never read as the line after the played move.
    const parts = [`Instead, ${best.san} was better.`];
    if (bestLine) {
      const o = bestLine.outcome;
      const capture = new Chess(m.fenBefore).get(m.bestUci.slice(2, 4) as never);
      if (o.mate) parts.push('It leads to a forced checkmate.');
      else if (o.swing >= 2) parts.push(`Its own line wins ${points(o.swing)} of material.`);
      else if (capture && capture.color !== toC(mover))
        parts.push(`It takes the ${PIECE_NAME[capture.type]} on ${m.bestUci.slice(2, 4)}.`);
      for (const motif of bestLine.motifs)
        if (!refutation?.motifs.includes(motif))
          patterns.push(
            `The better move uses a ${MOTIF_LABEL[motif].toLowerCase()}: ${MOTIF_MEANING[motif]}`,
          );
    }
    sentences.push(parts.join(' '));
  }

  // A missed mate is an engine fact (it reported a forced mate), not an interpretation.
  if (m.motifs.includes('missed_mate') && !bestLine?.outcome.mate)
    sentences.push(`${MOTIF_LABEL.missed_mate}: ${MOTIF_MEANING.missed_mate}`);
  if (m.motifs.includes('back_rank') && !refutation?.motifs.length)
    patterns.push(`${MOTIF_LABEL.back_rank}: ${MOTIF_MEANING.back_rank}`);
  if (m.clockSeconds !== null && m.clockSeconds < 60)
    sentences.push(`You had ${Math.round(m.clockSeconds)} seconds left on your clock.`);

  return { mover, played, best, refutation, bestLine, sentences, patterns };
}
