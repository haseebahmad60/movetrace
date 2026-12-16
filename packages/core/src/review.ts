import { Chess } from 'chess.js';
import { gameAccuracy } from './accuracy';
import { classifyMove, DECIDED_CP, moverOf } from './classify';
import { forColor, toCentipawns, winPercent, type Color, type Eval } from './eval';
import type { GamePly } from './game';
import type { PositionAnalysis } from './mistakes';

/*
 * Game review (decision D-051): every move of a game, for both players, given a label,
 * plus accuracy, counts and the key moments. Built only from the stored analysis, so it
 * costs nothing to open. The error labels come from classifyMove, the same rule that
 * fills the Mistakes page, so the two pages never disagree.
 */

export type MoveLabel =
  'best' | 'good' | 'forced' | 'inaccuracy' | 'mistake' | 'blunder' | 'missed_win';

/** In review order: good news first. */
export const MOVE_LABELS: MoveLabel[] = [
  'best',
  'good',
  'forced',
  'inaccuracy',
  'mistake',
  'blunder',
  'missed_win',
];

export const MOVE_LABEL_TEXT: Record<MoveLabel, string> = {
  best: 'Best',
  good: 'Good',
  forced: 'Only legal move',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
  missed_win: 'Missed win',
};

/** The labels that count as errors and get an explanation. */
export const ERROR_LABELS: MoveLabel[] = ['inaccuracy', 'mistake', 'blunder', 'missed_win'];

/** Lichess's inaccuracy line: 10 points of win chance. Mistakes start at 20 (D-010). */
export const INACCURACY_DROP = 10;

export interface ReviewedMove {
  ply: number;
  color: Color;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  /** "12." or "12...". */
  moveLabel: string;
  label: MoveLabel;
  /** The mover's win chance before and after the move, 0 to 100. */
  winBefore: number;
  winAfter: number;
  /** winBefore - winAfter, never below 0. */
  drop: number;
  /** White's win chance after the move, for the graph. */
  whiteWinAfter: number;
  bestUci: string | null;
  /** The engine's line from the position before the move (starts with bestUci). */
  bestLine: string[];
  /** The engine's line after the move that was played: how it can be punished. */
  replyLine: string[];
  evalAfter: Eval;
}

export interface PlayerSummary {
  accuracy: number | null;
  counts: Record<MoveLabel, number>;
}

export interface GameReview {
  moves: ReviewedMove[];
  /** White's win chance before the first move. */
  startWhiteWin: number;
  white: PlayerSummary;
  black: PlayerSummary;
  /** Plies worth jumping to: the biggest errors and swings, in game order. */
  keyMoments: number[];
}

/** White's win chance for one analyzed position. `whiteToMove` settles "mate 0". */
function whiteWin(e: Eval, whiteToMove: boolean): number {
  if (e.mate === 0) return whiteToMove ? 0 : 100;
  return winPercent(toCentipawns(e));
}

const round1 = (x: number) => Math.round(x * 10) / 10;

function emptyCounts(): Record<MoveLabel, number> {
  return Object.fromEntries(MOVE_LABELS.map((l) => [l, 0])) as Record<MoveLabel, number>;
}

/** Labels one move. Error labels follow classifyMove; inaccuracy adds Lichess's 10 points. */
function labelMove(p: GamePly, before: PositionAnalysis, after: PositionAnalysis): MoveLabel {
  if (new Chess(p.fenBefore).moves().length === 1) return 'forced';
  if (!before.bestUci) return 'good';
  const c = classifyMove({
    ply: p.ply,
    evalBefore: before.eval,
    evalAfter: after.eval,
    playedUci: p.uci,
    bestUci: before.bestUci,
  });
  if (c) return c.kind;
  if (p.uci === before.bestUci) return 'best';
  // Same "already decided" rule as classifyMove: no inaccuracies in a won or lost game.
  const mover = moverOf(p.ply);
  const cpBefore = before.eval.mate === 0 ? 0 : forColor(toCentipawns(before.eval), mover);
  const cpAfter =
    after.eval.mate === 0 ? DECIDED_CP * 10 : forColor(toCentipawns(after.eval), mover);
  if (cpBefore <= -DECIDED_CP) return 'good';
  if (cpBefore >= DECIDED_CP && cpAfter >= DECIDED_CP / 2) return 'good';
  const drop = winPercent(cpBefore) - winPercent(cpAfter);
  return drop >= INACCURACY_DROP ? 'inaccuracy' : 'good';
}

const SEVERITY: Record<MoveLabel, number> = {
  best: 0,
  good: 0,
  forced: 0,
  inaccuracy: 1,
  mistake: 2,
  blunder: 3,
  missed_win: 3,
};

/**
 * Reviews a whole game. `positions[i]` is the analysis before ply i, so there is one more
 * position than plies.
 */
export function reviewGame(plies: GamePly[], positions: PositionAnalysis[]): GameReview {
  if (positions.length !== plies.length + 1) {
    throw new Error(`Need ${plies.length + 1} analyzed positions, got ${positions.length}`);
  }
  const white = { accuracy: gameAccuracy(positions, 'white'), counts: emptyCounts() };
  const black = { accuracy: gameAccuracy(positions, 'black'), counts: emptyCounts() };

  const moves: ReviewedMove[] = plies.map((p) => {
    const before = positions[p.ply]!;
    const after = positions[p.ply + 1]!;
    const color = moverOf(p.ply);
    const wBefore = whiteWin(before.eval, color === 'white');
    const wAfter = whiteWin(after.eval, color !== 'white');
    const winBefore = color === 'white' ? wBefore : 100 - wBefore;
    const winAfter = color === 'white' ? wAfter : 100 - wAfter;
    const label = labelMove(p, before, after);
    (color === 'white' ? white : black).counts[label]++;
    const fullMove = Math.floor(p.ply / 2) + 1;
    return {
      ply: p.ply,
      color,
      san: p.san,
      uci: p.uci,
      fenBefore: p.fenBefore,
      fenAfter: p.fenAfter,
      moveLabel: `${fullMove}${color === 'white' ? '.' : '...'}`,
      label,
      winBefore: round1(winBefore),
      winAfter: round1(winAfter),
      drop: round1(Math.max(0, winBefore - winAfter)),
      whiteWinAfter: round1(wAfter),
      bestUci: before.bestUci,
      bestLine: before.pv ?? (before.bestUci ? [before.bestUci] : []),
      replyLine: after.pv ?? (after.bestUci ? [after.bestUci] : []),
      evalAfter: after.eval,
    };
  });

  // Key moments: the five worst errors, by label and then by how much they cost.
  const keyMoments = moves
    .filter((m) => SEVERITY[m.label] > 0)
    .sort((a, b) => SEVERITY[b.label] - SEVERITY[a.label] || b.drop - a.drop)
    .slice(0, 5)
    .map((m) => m.ply)
    .sort((a, b) => a - b);

  return {
    moves,
    startWhiteWin: round1(whiteWin(positions[0]!.eval, true)),
    white,
    black,
    keyMoments,
  };
}

/**
 * The mistake explanations speak to the player ("you", "your"). In a review the opponent's
 * errors are explained too, so this rewrites a sentence about `name` instead.
 */
export function aboutOpponent(sentence: string, name: string): string {
  return sentence
    .replace(/^You had/, `${name} had`)
    .replace(/^You /, `${name} `)
    .replace(/\byour\b/g, 'their')
    .replace(/\bYour\b/g, 'Their')
    .replace(/\byou\b/g, 'they');
}
