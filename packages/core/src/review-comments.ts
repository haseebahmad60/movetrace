import { forColor, type Color } from './eval';
import type { Exchange } from './balance';
import { DRAWN, explainMistake, lineSteps, type PreviousMove } from './explain';
import { factsText, moveFacts } from './move-facts';
import { clockText, type MoveTime } from './move-times';

import { aboutOpponent, ERROR_LABELS, type GameReview, type ReviewedMove } from './review';

/*
 * The coach's note for every move of a review (D-091). Most moves in a game are fine, and
 * the old note said "A decent move" for all of them. Now it says what the move does, what
 * it answers, and what the better move would have done. Same rule as the mistake
 * explanations: only what the board and the engine's numbers show.
 */

/** Below this gap the better move isn't worth reading about. */
const WORTH_NAMING = 3;
/** With this much win chance on either side, a small slip changes nothing. */
const SETTLED = 93;

export interface CommentNames {
  you: Color;
  names: Record<Color, string>;
}

export interface MoveComment {
  sentences: string[];
  /** Pattern names, kept apart from the facts (D-065). Errors only. */
  patterns: string[];
}

function previousOf(review: GameReview, ply: number): (PreviousMove & ReviewedMove) | null {
  return review.moves[ply - 1] ?? null;
}

/**
 * The exchange still going on before a move: the captures right before it, all on one
 * square. Without it, the rook that ends a rook trade would count as a lost rook (D-180).
 */
function exchangeBefore(review: GameReview, ply: number): Exchange | null {
  const out: Exchange = { lost: [], won: [] };
  const square = review.moves[ply - 1]?.uci.slice(2, 4);
  for (let i = ply - 1; i >= 0; i--) {
    const m = review.moves[i]!;
    if (!m.captured || m.uci.slice(2, 4) !== square) break;
    ((ply - i) % 2 ? out.lost : out.won).push(m.captured);
  }
  return out.lost.length ? out : null;
}

function sanOf(fen: string, uci: string): string {
  return lineSteps(fen, [uci])[0]?.san ?? uci;
}

export function commentOnMove(
  review: GameReview,
  ply: number,
  who: CommentNames,
  time: MoveTime | null = null,
): MoveComment {
  const move = review.moves[ply]!;
  const mine = move.color === who.you;
  return ERROR_LABELS.includes(move.label)
    ? onError(review, move, mine, who.names[move.color], time)
    : { sentences: onGoodMove(review, move, mine, who.names[move.color]), patterns: [] };
}

/**
 * The engine's better move, or null when there is nothing better to show: the move played was
 * its first choice, the only legal one, or a known opening move (D-555).
 */
export function betterMove(move: ReviewedMove): string | null {
  if (!move.bestUci || move.bestUci === move.uci) return null;
  return move.label === 'book' || move.label === 'forced' ? null : move.bestUci;
}

/** What the best move would have changed, said while it stands on the board (D-555). */
export function commentOnBest(move: ReviewedMove, you: Color): string {
  const mateIn = move.evalBefore.mate ? forColor(move.evalBefore.mate, move.color) : 0;
  if (mateIn > 0) return `It forces checkmate in ${mateIn}.`;
  const [best, played] = [Math.round(move.winBefore), Math.round(move.winAfter)];
  if (best <= played) return `${move.san} was about as good.`;
  return `It keeps ${move.color === you ? 'your' : 'their'} winning chance at ${best}%, not ${played}%.`;
}

function onError(
  review: GameReview,
  move: ReviewedMove,
  mine: boolean,
  name: string,
  time: MoveTime | null,
): MoveComment {
  if (!move.bestUci) return { sentences: [], patterns: [] };
  const e = explainMistake(
    {
      fenBefore: move.fenBefore,
      playedUci: move.uci,
      bestUci: move.bestUci,
      winBefore: move.winBefore,
      winAfter: move.winAfter,
      kind: move.label === 'inaccuracy' ? 'mistake' : (move.label as 'mistake'),
      motifs: [],
      bestLine: move.bestLine,
      refutationLine: move.replyLine,
      ...(move.drawnBy && { drawnBy: move.drawnBy }),
    },
    previousOf(review, move.ply),
    {
      before: exchangeBefore(review, move.ply),
      evalBefore: move.evalBefore,
      evalAfter: move.evalAfter,
    },
  );
  const sentences = [...e.sentences];
  const spent = time?.spent ?? null;
  const left = time?.left ?? null;
  const had = time?.before ?? null;
  if (mine && spent !== null && left !== null) {
    if (had !== null && had < 30)
      sentences.push(`You had ${clockText(had)} on the clock for this move.`);
    else if (spent <= 3 && left > 60 && move.ply > 9)
      sentences.push(
        `You played it in ${Math.max(1, Math.round(spent))} ${Math.round(spent) <= 1 ? 'second' : 'seconds'} with ${clockText(left)} left. There was time to check.`,
      );
  }
  const told = (list: string[]) => (mine ? list : list.map((s) => aboutOpponent(s, name)));
  return { sentences: told(sentences), patterns: told(e.patterns) };
}

function onGoodMove(review: GameReview, move: ReviewedMove, mine: boolean, name: string): string[] {
  const out: string[] = [];
  const you = mine ? 'you' : name;
  const previous = previousOf(review, move.ply);
  const facts = moveFacts(move.fenBefore, move.uci, {
    previousUci: previous?.uci,
    previousCaptured: previous?.captured,
  });
  if (facts.length) out.push(`${move.san} ${factsText(facts)}.`);
  if (move.drawnBy) out.push(`${move.san} ${DRAWN[move.drawnBy]}`);

  if (move.label === 'book') {
    if (review.opening?.ply === move.ply) out.push(`Last book move: ${review.opening.name}.`);
    return out.length ? out : ['A known opening move.'];
  }
  if (move.label === 'forced') return ['The only legal move.', ...out];

  // Finding the answer to the other player's error is the most useful thing to say.
  const punishes =
    !!previous && ERROR_LABELS.includes(previous.label) && previous.drop - move.drop >= 10;
  if (punishes)
    out.push(
      `It answers the mistake ${previous.moveLabel} ${previous.san}: ${you} ${mine ? 'go' : 'goes'} from ${Math.round(100 - previous.winBefore)}% to ${Math.round(move.winAfter)}%.`,
    );

  if (move.label === 'brilliant')
    out.push('It gives up a piece, and the engine agrees that it works.');
  if ((move.label === 'brilliant' || move.label === 'great') && move.second)
    out.push(
      `It is the only good move: the next best, ${sanOf(move.fenBefore, move.second.uci)}, leaves ${mine ? 'you' : 'them'} at ${Math.round(move.second.win)}% instead of ${Math.round(move.winAfter)}%.`,
    );

  const settled = move.winAfter >= SETTLED || move.winBefore <= 100 - SETTLED;
  if (move.bestUci && move.bestUci !== move.uci && !settled && move.drop >= WORTH_NAMING) {
    const better = moveFacts(move.fenBefore, move.bestUci, {
      previousUci: previous?.uci,
      previousCaptured: previous?.captured,
    }).filter((f) => !facts.includes(f));
    out.push(
      `${sanOf(move.fenBefore, move.bestUci)} was ${Math.round(move.drop)} points better.${better.length ? ` It ${factsText(better)}.` : ''}`,
    );
  }
  if (!out.length) {
    if (move.winAfter >= SETTLED)
      out.push(`${mine ? 'You are' : `${name} is`} winning. Any safe move does it.`);
    else if (move.winBefore <= 100 - SETTLED)
      out.push('The position is lost, so the choice matters little.');
    else if (move.label === 'best') out.push("Stockfish's first choice.");
    else out.push('A quiet move that changes little.');
  }
  return out;
}
