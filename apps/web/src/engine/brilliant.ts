import {
  BRILLIANT_GAP,
  gapToSecond,
  maybeBrilliant,
  QUICK_DEPTH,
  reviewGame,
  type GamePly,
  type PositionAnalysis,
  type PositionHistory,
  type ReviewPosition,
} from '@movetrace/core';
import type { BrilliantMoves } from '../data/db';
import { reportError } from '../errors';
import { loadOpeningNames } from '../openings/opening-names';
import type { Engine } from './engine';
import { DEFAULT_DEPTH } from './settings';

/** A gap this much smaller than the smallest that counts is not worth a deeper look. */
const SECOND_MARGIN = 5;

type Second = NonNullable<ReviewPosition['second']>;

/**
 * The best other move, when it is so much worse that the played one may be brilliant or great.
 * A quick look finds out that most are not.
 */
export async function secondBest(
  engine: Engine,
  fen: string,
  best: PositionAnalysis,
  history?: PositionHistory,
): Promise<Second | null> {
  for (const depth of [QUICK_DEPTH, DEFAULT_DEPTH]) {
    const lines = await engine.lines(fen, depth, 2, history);
    const second = lines.find((l) => l.uci !== best.bestUci);
    if (!second || gapToSecond(fen, best.eval, second.eval) < BRILLIANT_GAP - SECOND_MARGIN)
      return null;
    if (depth === DEFAULT_DEPTH) return second;
  }
  return null;
}

export type FoundBrilliant = Pick<BrilliantMoves, 'plies' | 'seconds'>;

/**
 * The brilliant moves of an analyzed game (D-645). Only a sacrifice needs `ask`, a search for
 * the second-best move, and most games have none. The verdict is the review's own, so a mark in
 * the Games list never leads to a move with another label. Null when the opening names can't be
 * loaded: without them a known opening trick would count.
 */
export async function findBrilliant(
  plies: GamePly[],
  positions: PositionAnalysis[],
  ask: (ply: number) => Promise<Second | null>,
): Promise<FoundBrilliant | null> {
  const seconds: BrilliantMoves['seconds'] = {};
  for (const [i, p] of plies.entries())
    if (maybeBrilliant(p, positions[i]!, positions[i + 1]!, plies[i - 1]))
      seconds[i] = await ask(i);
  if (!Object.values(seconds).some(Boolean)) return { plies: [], seconds };
  let names;
  try {
    names = await loadOpeningNames();
  } catch (err) {
    reportError(err, 'Opening names for brilliant moves');
    return null;
  }
  const { moves } = reviewGame(
    plies,
    positions.map((p, i) => ({ ...p, second: seconds[i] ?? null })),
    (key) => names[key],
  );
  return { plies: moves.filter((m) => m.label === 'brilliant').map((m) => m.ply), seconds };
}
