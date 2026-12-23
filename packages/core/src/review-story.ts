import { moverOf } from './classify';
import type { Color } from './eval';
import type { GameResult } from './game';
import { clockText, type MoveTime } from './move-times';
import { ERROR_LABELS, type GameReview, type ReviewedMove } from './review';

/*
 * The game in a few sentences (D-092): how the opening went, where it turned, when it was
 * decided, and how it ended. A table of counts doesn't say any of that. Built from the
 * win chances, so it can be checked against the graph.
 */

/** From here on a side is called "winning". */
const WINNING = 75;

export interface StoryInput {
  you: Color;
  names: Record<Color, string>;
  result: GameResult;
  /** The PGN's Termination tag, like "magnus won on time". */
  termination: string | null;
}

/** The Termination tag of a PGN, or null. */
export function terminationOf(pgn: string): string | null {
  return /\[Termination "([^"]*)"\]/.exec(pgn)?.[1] || null;
}

function standing(win: number, opponent: string): string {
  if (win >= WINNING) return `you were winning (${Math.round(win)}%)`;
  if (win >= 57) return `you were better (${Math.round(win)}%)`;
  if (win > 43) return `the game was even (${Math.round(win)}%)`;
  if (win > 100 - WINNING) return `${opponent} was better (${Math.round(100 - win)}%)`;
  return `${opponent} was winning (${Math.round(100 - win)}%)`;
}

const named = (m: ReviewedMove) => `${m.moveLabel} ${m.san}`;

export function reviewStory(review: GameReview, input: StoryInput): string[] {
  const { moves } = review;
  if (!moves.length) return [];
  const opponent = input.names[input.you === 'white' ? 'black' : 'white'];
  const yourWin = (m: ReviewedMove) =>
    input.you === 'white' ? m.whiteWinAfter : 100 - m.whiteWinAfter;
  /** Each sentence with the move it is about, so the story can be told in game order. */
  const parts: { ply: number; text: string }[] = [];
  const say = (ply: number, text: string) => parts.push({ ply, text });
  const last = moves.at(-1)!;
  const won = input.result === 'win';
  const lost = input.result === 'loss';

  const opening = moves.filter((m) => m.phase === 'opening').at(-1);
  if (opening && opening !== last)
    say(opening.ply, `After the opening ${standing(yourWin(opening), opponent)}.`);

  const errors = moves.filter((m) => ERROR_LABELS.includes(m.label));
  const worst = errors.filter((m) => m.color === input.you).sort((a, b) => b.drop - a.drop)[0];
  if (worst)
    say(
      worst.ply,
      `Your most expensive move was ${named(worst)}: ${Math.round(worst.winBefore)}% to ${Math.round(worst.winAfter)}%.`,
    );

  // The first move after which the winner stayed at WINNING or more until the end.
  const winnerWin = (m: ReviewedMove) => (won ? yourWin(m) : 100 - yourWin(m));
  let from = moves.length;
  if (won || lost) while (from > 0 && winnerWin(moves[from - 1]!) >= WINNING) from--;
  const decided = moves[from];
  if (decided)
    say(
      decided.ply,
      `${won ? 'You were' : `${opponent} was`} winning for good from ${named(decided)}.`,
    );

  // Winning at some point without a win at the end, or a win from a lost position.
  const best = moves.reduce((a, b) => (yourWin(b) > yourWin(a) ? b : a));
  const low = moves.reduce((a, b) => (yourWin(b) < yourWin(a) ? b : a));
  if (!won && yourWin(best) >= WINNING)
    say(best.ply, `You were winning after ${named(best)} (${Math.round(yourWin(best))}%).`);
  if (won && decided && yourWin(low) <= 100 - WINNING)
    say(
      low.ply,
      `You were losing after ${named(low)} (${Math.round(yourWin(low))}%) and came back.`,
    );

  // Chances the opponent gave and you gave back on the next move.
  const missed = errors.filter((m) => {
    const answer = moves[m.ply + 1];
    return m.color !== input.you && !!answer && answer.drop >= 10 && answer.drop >= m.drop / 2;
  });
  if (missed.length)
    say(
      missed[0]!.ply,
      missed.length === 1
        ? `${opponent} gave you a chance with ${named(missed[0]!)} that you didn't take.`
        : `${opponent} gave you ${missed.length} chances that you didn't take, the first with ${named(missed[0]!)}.`,
    );

  const out = parts.sort((a, b) => a.ply - b.ply).map((p) => p.text);
  if (!worst) out.push('Stockfish marks none of your moves as an error.');

  // How it ended, when the board alone doesn't say.
  const how = input.termination && !/checkmate|resign/i.test(input.termination);
  const ending = how ? `${input.termination}.` : '';
  if (!won && !lost && yourWin(last) >= WINNING)
    out.push(
      `${ending || 'The game was drawn.'} You were still winning then (${Math.round(yourWin(last))}%).`,
    );
  else if ((won || lost) && !decided)
    out.push(`${ending} In the last position ${standing(yourWin(last), opponent)}.`.trim());
  else if (ending) out.push(ending);
  return out;
}

export interface TimeUse {
  /** Average seconds per move. */
  average: number;
  longest: { ply: number; spent: number };
}

/** How one player used their clock, or null without clock readings. */
export function timeUse(times: MoveTime[], color: Color, first: Color = 'white'): TimeUse | null {
  const own = times.flatMap((t, ply) =>
    t.spent !== null && moverOf(ply, first) === color ? [{ ply, spent: t.spent }] : [],
  );
  if (!own.length) return null;
  return {
    average: own.reduce((s, t) => s + t.spent, 0) / own.length,
    longest: own.reduce((a, b) => (b.spent > a.spent ? b : a)),
  };
}

/** "8s", "1:12" */
export function spentText(seconds: number): string {
  if (seconds < 10) return `${Math.round(seconds * 10) / 10}s`;
  return seconds < 60 ? `${Math.round(seconds)}s` : clockText(seconds);
}
