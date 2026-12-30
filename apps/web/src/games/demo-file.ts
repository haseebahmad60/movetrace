import type { Game, PackedPosition } from '@movetrace/core';

/*
 * The demo games as they are in public/sample/demo.json (D-570). scripts/build-demo.ts writes
 * the file and demo.ts reads it.
 */

/** Whose games they are. No one on Chess.com can have a space in their name. */
export const DEMO_ACCOUNT = 'demo player';

/** What the ids of the demo games start with. The ids of real games are numbers. */
export const DEMO_ID = 'chesscom:demo-';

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
