import type { Game, PositionAnalysis } from '@movetrace/core';

/*
 * The demo games as they are in public/sample/demo.json (D-570). scripts/build-demo.ts writes
 * the file and demo.ts reads it.
 */

/** Whose games they are. No one on Chess.com can have a space in their name. */
export const DEMO_ACCOUNT = 'demo player';

/** What the ids of the demo games start with. The ids of real games are numbers. */
export const DEMO_ID = 'chesscom:demo-';

/** The engine's score and its line: [30, "e2e4 e7e5"], or ["#-3", "..."] for a mate. */
export type PackedPosition = [
  score: number | string,
  line: string,
  draw?: PositionAnalysis['draw'],
];

export interface DemoGame {
  pgn: string;
  /** Seconds before the newest game. The dates are counted back from the day of the visit. */
  ago: number;
  color: Game['color'];
  result: Game['result'];
  opponent: string;
  rating: number;
  opponentRating: number;
  /** Every position of the game, the last one too. */
  positions: PackedPosition[];
  /** How many moves were good instead of each mistake, by ply (D-550). */
  good: Record<number, number>;
}

export interface DemoFile {
  depth: number;
  games: DemoGame[];
}

export function packPosition(p: PositionAnalysis): PackedPosition {
  const score = p.eval.mate !== undefined ? `#${p.eval.mate}` : p.eval.cp;
  // The line starts with the best move, except in the rare case that the engine changed its mind.
  const line = p.bestUci && p.pv?.[0] !== p.bestUci ? [p.bestUci] : (p.pv ?? []);
  return p.draw ? [score, line.join(' '), p.draw] : [score, line.join(' ')];
}

export function unpackPosition([score, line, draw]: PackedPosition): PositionAnalysis {
  const pv = line ? line.split(' ') : [];
  return {
    eval: typeof score === 'number' ? { cp: score } : { mate: Number(score.slice(1)) },
    bestUci: pv[0] ?? null,
    pv,
    ...(draw && { draw }),
  };
}
