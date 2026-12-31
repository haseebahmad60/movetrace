import type { RuleDraw } from './repetition';
import { Chess } from 'chess.js';
import { gameAccuracy, phaseAccuracy } from './accuracy';
import { capturedBy } from './balance';
import { classifyMove, DECIDED_CP, sideToMove } from './classify';
import { forColor, toCentipawns, winPercent, type Color, type Eval } from './eval';
import type { GamePly } from './game';
import type { PositionAnalysis } from './mistakes';
import { gamePhase, type Phase } from './phase';
import { positionKey } from './position-key';

/*
 * Game review (decision D-051): every move of a game, for both players, given a label,
 * plus accuracy, counts and the key moments. Built only from the stored analysis, so it
 * costs nothing to open. The error labels come from classifyMove, the same rule that
 * fills the Mistakes page, so the two pages never disagree.
 */
export type MoveLabel =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'forced'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'missed_win';

/** In review order: good news first. */
export const MOVE_LABELS: MoveLabel[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'forced',
  'inaccuracy',
  'mistake',
  'blunder',
  'missed_win',
];

export const MOVE_LABEL_TEXT: Record<MoveLabel, string> = {
  brilliant: 'Brilliant',
  great: 'Great',
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  book: 'Book',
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
  /** This move ended the game in a draw by this rule (D-274). */
  drawnBy?: RuleDraw;
  evalBefore: Eval;
  evalAfter: Eval;
  phase: Phase;
  /** The piece this move captured ("n"), or null. */
  captured: string | null;
  /** The engine's second choice before the move and the win chance it kept, if known. */
  second: { uci: string; win: number } | null;
}

export interface PlayerSummary {
  accuracy: number | null;
  /** Null for a phase the player hardly played (D-092). */
  phases: Record<Phase, number | null>;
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
  /** The last position of the game with a known opening name, and the move that reached it. */
  opening: { name: string; ply: number } | null;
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

/**
 * A review position: the analysis before a move, plus the engine's second-best move when
 * the review ran with MultiPV 2 (decision D-052).
 */
export type ReviewPosition = PositionAnalysis & {
  second?: { uci: string; eval: Eval } | null;
};

/** Thresholds in points of win chance, for the mover. */
export const EXCELLENT_DROP = 2;
/** Great: every other move is at least this much worse than the one played. */
export const GREAT_GAP = 20;
/** Brilliant: a sacrifice that is at least this much better than every other move. */
export const BRILLIANT_GAP = GREAT_GAP / 2;

const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** The mover's view, in centipawns. "mate 0" means the side to move is mated. */
function cpFor(e: Eval, mover: Color, sideToMoveIsMover: boolean): number {
  if (e.mate === 0) return sideToMoveIsMover ? -10_000 : 10_000;
  return forColor(toCentipawns(e), mover);
}

/**
 * A sacrifice: the move leaves a knight, bishop, rook or queen where the opponent can take
 * it and come out ahead, either with a cheaper piece or because nothing defends it. A
 * capture of something worth as much is a trade, not a sacrifice. Only pieces that may really
 * take it count (D-645): a king can't take a defended piece, and a pinned piece can't move.
 */
export function isSacrifice(fenBefore: string, uci: string): boolean {
  const chess = new Chess(fenBefore);
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const piece = chess.get(from as never);
  if (!piece || piece.type === 'p' || piece.type === 'k') return false;
  const captured = chess.get(to as never);
  try {
    chess.move({ from, to, promotion: uci[4] ?? 'q' });
  } catch {
    return false;
  }
  const value = PIECE_VALUE[uci[4] ?? piece.type]!;
  if (captured && PIECE_VALUE[captured.type]! >= value) return false;
  const them = piece.color === 'w' ? 'b' : 'w';
  // Quick, and it settles most moves. The legal moves take longer.
  if (!chess.isAttacked(to as never, them)) return false;
  const takers = chess.moves({ verbose: true }).filter((m) => m.to === to);
  if (!takers.length) return false;
  const cheapest = Math.min(...takers.map((m) => PIECE_VALUE[m.piece]!));
  const defended = chess.isAttacked(to as never, piece.color);
  return cheapest < value || !defended;
}

/**
 * Can this move be brilliant or great? Then the review needs the engine's second choice
 * (D-551). It must be the engine's move, in a game that isn't decided. Taking back a piece that
 * was just taken is obvious, however much better it is, and a forced move is no choice.
 */
export function needsSecond(
  p: GamePly,
  before: PositionAnalysis,
  previous: GamePly | undefined,
): boolean {
  if (p.uci !== before.bestUci) return false;
  if (
    previous &&
    p.san.includes('x') &&
    previous.san.includes('x') &&
    previous.uci.slice(2, 4) === p.uci.slice(2, 4)
  )
    return false;
  const cp = cpFor(before.eval, sideToMove(p.fenBefore), true);
  return Math.abs(cp) < DECIDED_CP && new Chess(p.fenBefore).moves().length > 1;
}

/** After a brilliant move you don't stand badly. */
const BRILLIANT_WIN = 45;

/**
 * Everything a brilliant move needs, except that it beats the second choice (D-645). About one
 * move in 200 gets this far, so few positions need another search.
 */
export function maybeBrilliant(
  p: GamePly,
  before: PositionAnalysis,
  after: PositionAnalysis,
  previous: GamePly | undefined,
): boolean {
  return (
    p.uci === before.bestUci &&
    winPercent(cpFor(after.eval, sideToMove(p.fenBefore), false)) >= BRILLIANT_WIN &&
    isSacrifice(p.fenBefore, p.uci) &&
    needsSecond(p, before, previous)
  );
}

/** The win chance (0-100) the best move keeps over the second-best, for the side to move. */
export function gapToSecond(fen: string, best: Eval, second: Eval): number {
  const win = (e: Eval) => winPercent(cpFor(e, sideToMove(fen), true));
  return win(best) - win(second);
}

/** Labels one move. Error labels follow classifyMove; inaccuracy adds Lichess's 10 points. */
function labelMove(
  p: GamePly,
  before: ReviewPosition,
  after: PositionAnalysis,
  previous: GamePly | undefined,
): MoveLabel {
  if (new Chess(p.fenBefore).moves().length === 1) return 'forced';
  if (!before.bestUci) return 'good';
  const mover = sideToMove(p.fenBefore);
  const c = classifyMove({
    ply: p.ply,
    mover,
    evalBefore: before.eval,
    evalAfter: after.eval,
    playedUci: p.uci,
    bestUci: before.bestUci,
  });
  if (c) return c.kind;
  const cpBefore = cpFor(before.eval, mover, true);
  const cpAfter = cpFor(after.eval, mover, false);
  const winBefore = winPercent(cpBefore);
  const winAfter = winPercent(cpAfter);

  if (p.uci === before.bestUci) {
    // Brilliant and great need the second-best line, which only the review analysis has.
    const second = before.second;
    if (second && needsSecond(p, before, previous)) {
      const gap = gapToSecond(p.fenBefore, before.eval, second.eval);
      if (gap >= BRILLIANT_GAP && maybeBrilliant(p, before, after, previous)) return 'brilliant';
      if (gap >= GREAT_GAP) return 'great';
    }
    return 'best';
  }
  // Same "already decided" rule as classifyMove: no inaccuracies in a won or lost game.
  if (cpBefore <= -DECIDED_CP) return 'good';
  if (cpBefore >= DECIDED_CP && cpAfter >= DECIDED_CP / 2) return 'good';
  const drop = winBefore - winAfter;
  if (drop >= INACCURACY_DROP) return 'inaccuracy';
  return drop < EXCELLENT_DROP ? 'excellent' : 'good';
}

const SEVERITY: Record<MoveLabel, number> = {
  brilliant: 0,
  great: 0,
  best: 0,
  excellent: 0,
  good: 0,
  book: 0,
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
export function reviewGame(
  plies: GamePly[],
  positions: ReviewPosition[],
  /** Opening names by positionKey (D-093). Without it no move is a book move. */
  openingName: (key: string) => string | undefined = () => undefined,
): GameReview {
  if (positions.length !== plies.length + 1) {
    throw new Error(`Need ${plies.length + 1} analyzed positions, got ${positions.length}`);
  }
  const phaseOf = (ply: number) => gamePhase(plies[ply]!.fenBefore, ply);
  // Black in a game set up with Black to move (D-270).
  const first: Color = plies.length ? sideToMove(plies[0]!.fenBefore) : 'white';
  const summary = (c: Color): PlayerSummary => ({
    accuracy: gameAccuracy(positions, c, first),
    phases: phaseAccuracy(positions, c, phaseOf, first),
    counts: emptyCounts(),
  });
  const white = summary('white');
  const black = summary('black');

  // Every move up to the last named position is a book move, also when a transposition
  // passed through positions without a name.
  let opening: GameReview['opening'] = null;
  for (const p of plies) {
    const name = openingName(positionKey(p.fenAfter));
    if (name) opening = { name, ply: p.ply };
  }

  const moves: ReviewedMove[] = plies.map((p) => {
    const before = positions[p.ply]!;
    const after = positions[p.ply + 1]!;
    const color = sideToMove(p.fenBefore);
    const wBefore = whiteWin(before.eval, color === 'white');
    const wAfter = whiteWin(after.eval, color !== 'white');
    const winBefore = color === 'white' ? wBefore : 100 - wBefore;
    const winAfter = color === 'white' ? wAfter : 100 - wAfter;
    let label = labelMove(p, before, after, plies[p.ply - 1]);
    // An error in a named line (a dubious gambit) is still an error, as on the Mistakes page.
    if (opening && p.ply <= opening.ply && !ERROR_LABELS.includes(label)) label = 'book';
    (color === 'white' ? white : black).counts[label]++;
    const fullMove = Math.floor((p.ply + (first === 'white' ? 0 : 1)) / 2) + 1;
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
      ...(after.draw && { drawnBy: after.draw }),
      evalBefore: before.eval,
      evalAfter: after.eval,
      phase: phaseOf(p.ply),
      captured: p.san.includes('x') ? capturedBy(p.fenBefore, p.uci) : null,
      second: before.second
        ? {
            uci: before.second.uci,
            win: round1(winPercent(cpFor(before.second.eval, color, true))),
          }
        : null,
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
    startWhiteWin: round1(whiteWin(positions[0]!.eval, first === 'white')),
    white,
    black,
    keyMoments,
    opening,
  };
}

export interface VerdictChange {
  ply: number;
  /** The normal scan's label. The deep scan's is on the move itself. */
  was: MoveLabel;
}

/**
 * Where a deeper scan of the same game changed the verdict (D-372): a move that became an
 * error, stopped being one, or is another kind of error now. Changes between two good
 * labels ("best" and "excellent") are left out, because they change nothing for the player.
 */
export function changedVerdicts(normal: GameReview, deep: GameReview): VerdictChange[] {
  return deep.moves.flatMap((m, ply) => {
    const was = normal.moves[ply]?.label;
    if (!was || was === m.label) return [];
    return SEVERITY[was] || SEVERITY[m.label] ? [{ ply, was }] : [];
  });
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
