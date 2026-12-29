import { Chess, type Square } from 'chess.js';
import { capturedBy, exchangeText, lineBalance, type Balance, type Exchange } from './balance';
import { forColor, type Color, type Eval } from './eval';
import { canTakeBack, couldTake, factsText, moveFacts } from './move-facts';
import { positionKey } from './position-key';
import type { Mistake } from './mistakes';
import type { RuleDraw } from './repetition';
import { MOTIF_LABEL, type Motif } from './motifs';
import {
  lineOutcome,
  lineTacticProofs,
  playUci,
  toC,
  VALUE,
  type LineOutcome,
  type PieceOn,
  type TacticProof,
} from './tactics';

/*
 * Turns a stored mistake and its engine lines into a short, factual explanation
 * (decision D-040). Every sentence comes from the position or the engine's line:
 * what was captured, whether it was defended, how much material the line wins, whether
 * it ends in mate. Nothing is guessed. Material is named as the reason only when the
 * better move would have kept it, and when the line shows no reason, it says so (D-180).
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
  /** The tactics the line proves, with their pieces. */
  tactics: TacticProof[];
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
   * Pattern names (fork, pin, back rank...) and the pieces they are about (D-552). These are Movetrace's
   * reading of the engine line: each needs the line as proof (D-065), but naming a
   * pattern is still an interpretation, so it is shown apart from the facts.
   */
  patterns: string[];
}

/** One-line definitions, for a label whose pieces can't be named: its line isn't stored. */
export const MOTIF_MEANING: Record<Motif, string> = {
  hanging_piece: 'a piece is left where it can be taken for free or for less.',
  free_piece: 'a piece could be taken for free or for less, and it was not taken.',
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
  return { steps, outcome: lineOutcome(fen, legal), tactics: lineTacticProofs(fen, legal) };
}

/** "your rooks on d8 and f8", "the king on e8 and the rook on a8" */
function piecesText(list: readonly PieceOn[], whose: 'your' | 'the'): string {
  const [a, b] = list;
  if (list.length === 2 && a!.type === b!.type)
    return `${whose} ${PIECE_NAME[a!.type]}s on ${a!.square} and ${b!.square}`;
  const named = list.map((p) => `${whose} ${PIECE_NAME[p.type]} on ${p.square}`);
  return named.length < 2 ? named.join() : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`;
}

/**
 * A tactic told with the move and the pieces on this board (D-552): "Bxe7 attacks your rooks on
 * d8 and f8 at once." `whose` says how to call the pieces it hits.
 */
export function tacticText(t: TacticProof, whose: 'your' | 'the'): string {
  const [a, b] = t.targets;
  const one = (p: PieceOn) => piecesText([p], whose);
  const move = t.ply ? `later in the line, ${t.san}` : t.san;
  switch (t.motif) {
    case 'fork':
      return `${move} attacks ${piecesText(t.targets, whose)} at once.`;
    case 'pin':
      return `${move} pins ${one(a!)} to the ${PIECE_NAME[b!.type]} on ${b!.square}.`;
    case 'skewer':
      return `${move} attacks ${one(a!)}, and the ${PIECE_NAME[b!.type]} on ${b!.square} stands behind it.`;
    case 'discovered_attack':
      return `${move} opens the line from the ${PIECE_NAME[t.by!.type]} on ${t.by!.square} to ${one(a!)}.`;
    case 'removing_the_defender':
      return `${move} takes ${one(a!)}, the only guard of the ${PIECE_NAME[b!.type]} on ${b!.square}.`;
    case 'deflection':
      return `${move} drags ${one(a!)} away${t.then ? `, and then comes ${t.then}` : ''}.`;
  }
}

/** The piece a line's first move takes, or null. */
function firstTaken(fen: string, line: LineReport | null): PieceOn | null {
  const uci = line?.steps[0]?.uci;
  const type = uci && capturedBy(fen, uci);
  return type ? { type, square: uci.slice(2, 4) } : null;
}

/** "Re1# is mate: your king on g1 is shut in by its own pieces." Null when the line doesn't show it. */
function backRankText(line: LineReport | null, mover: Color): string | null {
  const last = line?.steps.at(-1);
  if (!line?.outcome.mate || !last) return null;
  const king = new Chess(last.fen)
    .board()
    .flat()
    .find((p) => p?.type === 'k' && p.color === toC(mover));
  return `${last.san} is mate: your king on ${king!.square} is shut in by its own pieces.`;
}

function points(n: number): string {
  return `${n} ${n === 1 ? 'point' : 'points'}`;
}

/**
 * The opponent's best answer to a move, and what it takes or attacks. Read from the board
 * only. `fenBefore` is the position before the played move: when that move took a piece
 * worth as much, the answer is a recapture and not a loss.
 */
function describeReply(fenBefore: string, played: MoveStep, reply: MoveStep): string {
  const mine = toC(played.color);
  const square = reply.uci.slice(2, 4) as Square;
  const after = new Chess(played.fen);
  const victim = after.get(square);
  if (victim && victim.color === mine) {
    const took = square === played.uci.slice(2, 4) ? capturedBy(fenBefore, played.uci) : null;
    if (took && VALUE[took]! >= VALUE[victim.type]!)
      return `The best answer is ${reply.san}, taking back on ${square}.`;
    // A piece can look defended when its defender is pinned, or look undefended when
    // another piece stands behind the attacker. Whether you can take back settles it.
    const end = canTakeBack(new Chess(reply.fen), square)
      ? ''
      : after.attackers(square, mine).length
        ? ", and you can't take back"
        : ', which nothing defended';
    return `The best answer is ${reply.san}, taking your ${PIECE_NAME[victim.type]} on ${square}${reply.san.endsWith('#') ? '' : end}.`;
  }
  if (reply.san.endsWith('+') || reply.san.endsWith('#'))
    return `The best answer is the check ${reply.san}.`;
  // Answering a check says nothing about why the move is strong.
  const facts = moveFacts(played.fen, reply.uci).filter((f) => f !== 'gets out of check');
  const side = reply.color === 'white' ? 'White' : 'Black';
  return `${side}'s best answer is ${reply.san}${facts.length ? `, which ${factsText(facts)}` : ''}.`;
}

/**
 * What makes a sacrifice work (D-501). When the reply gives up a bigger piece for a smaller
 * one, "Bxf7+, taking your pawn" explains nothing: the point is what comes after you take
 * it. Null when the reply is no sacrifice, or the line doesn't take it.
 */
function describeSacrifice(played: MoveStep, steps: MoveStep[]): string | null {
  const [reply, back, next, , later] = steps;
  if (!reply || !back || !next) return null;
  const square = reply.uci.slice(2, 4);
  const given = capturedBy(reply.fen, back.uci);
  if (!given || back.uci.slice(2, 4) !== square) return null;
  const bait = capturedBy(played.fen, reply.uci);
  if (VALUE[given]! - (bait ? VALUE[bait]! : 0) < 2) return null;

  const start = `It gives up a ${PIECE_NAME[given]}: after ${back.san} comes ${next.san}`;
  const won = capturedBy(back.fen, next.uci);
  if (won && VALUE[won]! >= 3) {
    // Taken back on the same square for as much: a trade in two steps, not a sacrifice.
    if (next.uci.slice(2, 4) === square && VALUE[won]! <= VALUE[given]!) return null;
    return `${start}, taking your ${PIECE_NAME[won]}.`;
  }
  // The "+" already says that it is a check.
  const facts = moveFacts(back.fen, next.uci).filter((f) => f !== 'gives check');
  const does = facts.length ? `, which ${factsText(facts)}` : '';
  const last = later && capturedBy(steps[3]!.fen, later.uci);
  const then =
    last && VALUE[last]! >= 3 ? ` Then ${later.san} takes your ${PIECE_NAME[last]}.` : '';
  return `${start}${does}.${then}`;
}

/** "In the engine's line you lose a rook for a bishop (2 points of material)." */
function lossText(b: Balance): string | null {
  if (b.net > -1) return null;
  // A promotion can make the difference without a capture to name.
  if (!b.lost.length)
    return `You end up ${points(-b.net)} of material worse off in the engine's line.`;
  return `In the engine's line you lose ${exchangeText(b.lost, b.won)} (${points(-b.net)} of material).`;
}

/**
 * How the piece the reply takes came to be lost: it was attacked already, or the played
 * move stopped guarding it or opened the line to it. Null when none of these is plain on
 * the board.
 */
function howItFell(fenBefore: string, played: MoveStep, reply: MoveStep): string | null {
  const from = reply.uci.slice(0, 2) as Square;
  const square = reply.uci.slice(2, 4) as Square;
  const left = played.uci.slice(0, 2) as Square;
  const before = new Chess(fenBefore);
  const after = new Chess(played.fen);
  const victim = after.get(square);
  const taker = before.get(from);
  if (square === played.uci.slice(2, 4) || !victim || victim.type === 'p' || !taker) return null;
  const name = PIECE_NAME[victim.type];
  const guards = (c: Chess) => c.attackers(square, victim.color);
  if (couldTake(before, from, square)) {
    if (guards(before).includes(left) && guards(after).length < guards(before).length)
      return `${played.san} stopped guarding the ${name}.`;
    // Guarded and not worth less than its attacker: not in danger before this move.
    if (guards(before).length && VALUE[taker.type]! >= VALUE[victim.type]!) return null;
    return `The ${name} was already attacked before ${played.san}.`;
  }
  if (between(from, square).includes(left)) return `${played.san} opened the line to the ${name}.`;
  return null;
}

/** The squares strictly between two squares on one line, or none. */
function between(a: string, b: string): string[] {
  const df = b.charCodeAt(0) - a.charCodeAt(0);
  const dr = Number(b[1]) - Number(a[1]);
  const n = Math.max(Math.abs(df), Math.abs(dr));
  if (df && dr && Math.abs(df) !== Math.abs(dr)) return [];
  return Array.from({ length: Math.max(0, n - 1) }, (_, i) =>
    String.fromCharCode(a.charCodeAt(0) + ((i + 1) * df) / n).concat(
      String(Number(a[1]) + ((i + 1) * dr) / n),
    ),
  );
}

/** The line comes back to a position it already had, so it is a draw by repetition. */
function repeats(played: MoveStep, steps: MoveStep[]): boolean {
  const keys = [played, ...steps].map((x) => positionKey(x.fen));
  return new Set(keys).size < keys.length;
}

/** Moves until `player` gives checkmate, when the engine sees a forced one. */
function mateFor(e: Eval | undefined, player: Color): number | null {
  if (e?.mate === undefined || e.mate === 0) return null;
  const n = forColor(e.mate, player);
  return n > 0 ? n : null;
}

const inMoves = (n: number) => `${n} ${n === 1 ? 'move' : 'moves'}`;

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
  /** The move ended the game in a draw by this rule, when it was played (D-274). */
  drawnBy?: RuleDraw;
}

/** What such a move does, after its name. */
export const DRAWN: Record<RuleDraw, string> = {
  repetition: 'brings the same position for the third time, so the game is a draw.',
  fifty_moves:
    'is the fiftieth move in a row without a capture or a pawn move, so the game is a draw.',
};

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
  if (w.inGame && w.drawnBy) return [...out, `${played.san} ${DRAWN[w.drawnBy]}`];
  const refutation = report(played.fen, w.line);
  if (refutation) {
    out.push(describeReply(w.fen, played, refutation.steps[0]!));
    const sacrifice = describeSacrifice(played, refutation.steps);
    if (sacrifice) out.push(sacrifice);
    const loss = lossText(lineBalance(w.fen, [w.uci, ...w.line], played.color));
    if (refutation.outcome.mate) out.push("The engine's line ends in checkmate.");
    else if (loss) out.push(loss);
  }
  const before = Math.round(w.winBefore);
  const now = Math.round(w.winAfter);
  // The game move was judged at a different depth, so its numbers wait for the explanation.
  if (!w.inGame && now < before) out.push(`Your winning chance goes from ${before}% to ${now}%.`);
  return out;
}

/** The opponent's move just before a position, and the piece it captured, if any. */
export interface PreviousMove {
  uci: string;
  captured: string | null;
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
    | 'clockBefore'
    | 'bestLine'
    | 'refutationLine'
    | 'drawnBy'
  >,
  /**
   * The move before this one, when the caller knows the game. Taking back a piece is then
   * told as taking back, and not as winning one.
   */
  previous: PreviousMove | null = null,
  /** More that a game review knows (D-180). */
  extra: {
    /** The exchange still going on before the move. Without it, only `previous` counts. */
    before?: Exchange | null;
    /** The engine's scores before and after the move, White's view: for forced mates. */
    evalBefore?: Eval;
    evalAfter?: Eval;
  } = {},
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
  const justLost = previous?.captured ?? null;
  const wb = Math.round(m.winBefore);
  const wa = Math.round(m.winAfter);
  const exchange = extra.before ?? (justLost ? { lost: [justLost], won: [] } : null);
  const bestUcis = bestLine?.steps.map((x) => x.uci) ?? [];
  const playedUcis = [m.playedUci, ...(refutation?.steps.map((x) => x.uci) ?? [])];
  // What each line changes from here on, to compare the two.
  const bestNet = bestLine ? lineBalance(m.fenBefore, bestUcis, mover).net : 0;
  const now = lineBalance(m.fenBefore, playedUcis, mover);
  // What the better line wins, counting the exchange it finishes.
  const bestBalance = bestLine ? lineBalance(m.fenBefore, bestUcis, mover, exchange) : null;
  const bestGain =
    !!bestBalance && bestBalance.net >= 1 && bestBalance.won.length > 0 && bestNet > now.net;
  const mated = mateFor(extra.evalAfter, mover === 'white' ? 'black' : 'white');
  const missedMate = mateFor(extra.evalBefore, mover);

  sentences.push(
    m.kind === 'missed_win'
      ? `You had a winning position (${wb}% winning chance) and ${played?.san ?? 'your move'} let it slip to ${wa}%.`
      : `${played?.san ?? 'Your move'} dropped your winning chance from ${wb}% to ${wa}%.`,
  );

  // What the opponent does about it.
  if (played && new Chess(played.fen).isStalemate())
    sentences.push(`${played.san} is stalemate, so the game is a draw.`);
  else if (played && m.drawnBy) sentences.push(`${played.san} ${DRAWN[m.drawnBy]}`);
  else if (played && refutation) {
    const reply = refutation.steps[0]!;
    sentences.push(describeReply(m.fenBefore, played, reply));
    const sacrifice = describeSacrifice(played, refutation.steps);
    if (sacrifice) sentences.push(sacrifice);
    const n = refutation.steps.length;
    // Only a loss that the better move avoids explains anything.
    // One pawn deep in the line is often won back a move later, so a single point counts
    // only when the reply takes it at once.
    const atOnce = !!capturedBy(played.fen, reply.uci);
    const loss = now.net < bestNet && (now.net <= -2 || atOnce) ? lossText(now) : null;
    const how = loss ? howItFell(m.fenBefore, played, reply) : null;
    if (how) sentences.push(how);
    // The better move takes back, the played one doesn't: that piece is the reason.
    const square = previous?.uci.slice(2, 4);
    const notTaken =
      justLost &&
      m.bestUci.slice(2, 4) === square &&
      m.playedUci.slice(2, 4) !== square &&
      bestNet > now.net;
    if (refutation.outcome.mate)
      sentences.push(`The engine's line ends in checkmate after ${inMoves(Math.ceil(n / 2))}.`);
    else if (mated) sentences.push(`It allows a forced checkmate in ${inMoves(mated)}.`);
    else if (loss) sentences.push(loss);
    else if (notTaken)
      sentences.push(
        `${played.san} doesn't take back the ${PIECE_NAME[justLost]} lost on ${square}.`,
      );
    else if (missedMate || bestLine?.outcome.mate) {
      // Said below, with the better move.
    } else if (bestGain)
      sentences.push(
        now.net === 0
          ? 'The material comes out even, but a chance to win some is gone.'
          : now.net > 0
            ? 'You still win some material, but less than you could.'
            : 'A chance to win material is gone.',
      );
    else if (wa >= 49 && wa <= 51 && repeats(played, refutation.steps))
      sentences.push('The opponent can repeat moves, and that is a draw.');
    else if (now.net >= 0 && m.winBefore - m.winAfter < 20)
      sentences.push("No material is lost in the engine's line. The position just gets worse.");
    // A big drop with nothing to show for it lies deeper than these moves. Then no reason is
    // given: the better line below says more than "there is no clear reason" did.
    // Motifs found on the reply (hanging piece, fork) and on the whole line.
    const say = (motif: Motif, text: string) => patterns.push(`${MOTIF_LABEL[motif]}: ${text}`);
    const hung = firstTaken(played.fen, refutation);
    if (m.motifs.includes('hanging_piece'))
      say('hanging_piece', hung ? `${piecesText([hung], 'your')}.` : MOTIF_MEANING.hanging_piece);
    if (m.motifs.includes('fork') && !refutation.tactics.some((t) => t.motif === 'fork'))
      say('fork', MOTIF_MEANING.fork);
    for (const t of refutation.tactics) say(t.motif, tacticText(t, 'your'));
  } else if (played) {
    sentences.push(
      'The engine line for this mistake is not stored yet. Open it in a moment to see how it is punished.',
    );
  }

  // What was better.
  if (best) {
    // Named as "instead", so its line is never read as the line after the played move.
    const facts = moveFacts(m.fenBefore, m.bestUci, {
      previousUci: previous?.uci,
      previousCaptured: justLost,
    });
    const parts = [
      `Instead, ${best.san} was better.${facts.length ? ` It ${factsText(facts)}.` : ''}`,
    ];
    if (bestLine) {
      if (missedMate && missedMate > 1)
        parts.push(`It starts a forced checkmate in ${inMoves(missedMate)}.`);
      else if (bestLine.outcome.mate && bestLine.steps.length > 1)
        parts.push('It leads to a forced checkmate.');
      else if (bestGain)
        parts.push(`Its own line wins ${exchangeText(bestBalance.won, bestBalance.lost)}.`);
      for (const t of bestLine.tactics)
        patterns.push(
          `In the better line, ${t.motif === 'removing_the_defender' ? '' : 'a '}${MOTIF_LABEL[t.motif].toLowerCase()}: ${tacticText(t, 'the')}`,
        );
    }
    sentences.push(parts.join(' '));
  }

  if (m.motifs.includes('free_piece')) {
    const free = firstTaken(m.fenBefore, bestLine);
    patterns.push(
      `${MOTIF_LABEL.free_piece}: ${free ? `${best!.san} takes ${piecesText([free], 'the')}.` : MOTIF_MEANING.free_piece}`,
    );
  }

  // A missed mate is an engine fact (it reported a forced mate), not an interpretation.
  if (m.motifs.includes('missed_mate') && !bestLine?.outcome.mate && !missedMate)
    sentences.push(`${MOTIF_LABEL.missed_mate}: ${MOTIF_MEANING.missed_mate}`);
  if (m.motifs.includes('back_rank') && !refutation?.tactics.length)
    patterns.push(
      `${MOTIF_LABEL.back_rank}: ${backRankText(refutation, mover) ?? MOTIF_MEANING.back_rank}`,
    );
  if (m.clockBefore != null && m.clockBefore < 60)
    sentences.push(`You had ${Math.round(m.clockBefore)} seconds on your clock for this move.`);

  return { mover, played, best, refutation, bestLine, sentences, patterns };
}
