import { beforeEach, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { Game } from '@movetrace/core';
import { db } from '../src/db';
import type { WorkerLike } from '../src/engine/engine';
import { analyzeForReview } from '../src/engine/review';

/**
 * A pretend Stockfish in MultiPV 2 mode: for any position it answers with the first two
 * legal moves as the best and second-best lines.
 */
class MultiPvWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  sent: string[] = [];
  private fen = '';

  private send(data: string) {
    setTimeout(() => this.onmessage?.({ data } as MessageEvent), 1);
  }

  postMessage(cmd: string) {
    this.sent.push(cmd);
    if (cmd === 'uci') this.send('uciok');
    else if (cmd === 'isready') this.send('readyok');
    else if (cmd.startsWith('position fen ')) this.fen = cmd.slice('position fen '.length);
    else if (cmd.startsWith('go')) {
      const moves = new Chess(this.fen).moves({ verbose: true }).map((m) => m.lan);
      if (!moves.length) {
        this.send('info depth 0 score mate 0');
        this.send('bestmove (none)');
        return;
      }
      this.send(`info depth 14 multipv 1 score cp 30 pv ${moves[0]}`);
      if (moves[1]) this.send(`info depth 14 multipv 2 score cp -50 pv ${moves[1]}`);
      this.send(`bestmove ${moves[0]}`);
    }
  }

  terminate() {}
}

const GAME: Game = {
  id: 'chesscom:r1',
  platform: 'chesscom',
  platformGameId: 'r1',
  account: 'me',
  url: 'https://www.chess.com/game/live/1',
  pgn: '1. e4 e5 2. Nf3 *',
  playedAt: 1,
  timeClass: 'rapid',
  timeControl: '600',
  color: 'white',
  result: 'draw',
  opponent: 'you',
  playerRating: null,
  opponentRating: null,
  openingEco: null,
};

describe('analyzeForReview', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('analyzes every position with two lines, reports progress and saves it', async () => {
    const workers: MultiPvWorker[] = [];
    const progress: number[] = [];
    const r = await analyzeForReview(GAME, (p) => progress.push(p.done), {
      engines: 2,
      createWorker: () => {
        const w = new MultiPvWorker();
        workers.push(w);
        return w;
      },
    });
    expect(workers).toHaveLength(2);
    expect(workers[0]!.sent).toContain('setoption name MultiPV value 2');
    expect(r.positions).toHaveLength(4);
    expect(r.positions.every((p) => p.second && p.second.uci !== p.bestUci)).toBe(true);
    expect(progress.at(-1)).toBe(4);
    expect((await db.gameReviews.get(GAME.id))?.positions).toHaveLength(4);
  });
});
