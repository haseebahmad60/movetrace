import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Game } from '@movetrace/core';
import { db } from '../src/data/db';
import { Engine, type WorkerLike } from '../src/engine/engine';
import { setPuzzleEngine } from '../src/puzzles/check-engine';
import {
  gameForToday,
  gameToOpen,
  loadSlippedGames,
  loadWonBacks,
  playOrder,
  saveNotWon,
  saveWonBack,
  wasWon,
} from '../src/win/slipped-wins';
import { firstTurn, holdWin, type WinTurn } from '../src/win/win-back';

const NOW = new Date(2026, 5, 20, 12).getTime();
const DAY = 86_400_000;

const game = (n: number, over: Partial<Game> = {}): Game => ({
  id: `chesscom:${n}`,
  platform: 'chesscom',
  account: 'alice',
  platformGameId: String(n),
  url: 'https://www.chess.com/game/live/1',
  pgn: '1. e4 e5 2. Nf3 Nc6 *',
  playedAt: n,
  timeControl: '600',
  timeClass: 'rapid',
  color: 'white',
  result: 'loss',
  opponent: 'x',
  playerRating: 1200,
  opponentRating: 1200,
  openingEco: null,
  ...over,
});
/** White is winning before ply 2 and gives it away with that move. */
const SLIPPED = [0, 0, 700, 0, 0];

const analyzed = async (n: number, cps: number[], over: Partial<Game> = {}) => {
  await db.games.put(game(n, over));
  await db.analyses.put({
    gameId: `chesscom:${n}`,
    depth: 14,
    positions: cps.map((cp) => ({ eval: { cp }, bestUci: null })),
    analyzedAt: 1,
    ms: 1,
  });
};
const today = async (now = NOW) => {
  const games = (await db.games.toArray()).sort((a, b) => b.playedAt - a.playedAt);
  const done = await db.analyses.toCollection().primaryKeys();
  return (await gameForToday(games, new Set(done), now))?.game.id ?? null;
};

describe('the games to win back (D-525)', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
    await analyzed(1, SLIPPED);
    await analyzed(2, SLIPPED, { result: 'draw' });
    await analyzed(3, SLIPPED, { result: 'win' });
    await analyzed(4, [0, 0, 100, 0, 0]);
    await db.games.put(game(5));
    // The analysis is about another version of the moves.
    await analyzed(6, [0, 0, 700, 0]);
  });

  it('lists the ones that were winning and not won, newest first', async () => {
    const list = await loadSlippedGames();
    expect(list.map((s) => s.game.id)).toEqual(['chesscom:2', 'chesscom:1']);
    expect(list[0]).toMatchObject({ from: 2, slip: 2, after: 50 });
    expect(list[0]!.win).toBe(list[0]!.before);
    expect(list[0]!.win).toBeGreaterThan(90);
  });

  it('gives the home page one game a day, the newest first', async () => {
    expect(await today()).toBe('chesscom:2');
    await saveWonBack('chesscom:2', true, NOW);
    expect(await today(NOW + 1_000)).toBeNull();
    expect(await today(NOW + DAY)).toBe('chesscom:1');
    await saveWonBack('chesscom:1', true, NOW + DAY);
    expect(await today(NOW + 2 * DAY)).toBeNull();
  });

  it('brings a game with a slip back when no other one waits', async () => {
    await saveWonBack('chesscom:2', false, NOW);
    expect(await today(NOW + DAY)).toBe('chesscom:1');
    await saveWonBack('chesscom:1', false, NOW + DAY);
    expect(await today(NOW + 2 * DAY)).toBe('chesscom:2');
    // Won back clean once, it is done, also when a later round isn't clean.
    await saveWonBack('chesscom:2', true, NOW + 2 * DAY);
    await saveWonBack('chesscom:2', false, NOW + 3 * DAY);
    expect(await loadWonBacks()).toMatchObject({
      'chesscom:2': { at: NOW + 3 * DAY, clean: true },
    });
    expect(playOrder([game(2), game(1)], await loadWonBacks()).map((g) => g.id)).toEqual([
      'chesscom:1',
    ]);
  });

  it('leaves out a game that was not won after all, without using up the day', async () => {
    await saveNotWon('chesscom:2');
    const done = await loadWonBacks();
    expect([wasWon(done, 'chesscom:2'), wasWon(done, 'chesscom:1')]).toEqual([false, true]);
    expect(await today()).toBe('chesscom:1');
  });

  it('opens the game in the address, else the next one, else one that is done', async () => {
    const opens = async (id: string | null) => (await gameToOpen(id))?.game.id;
    expect(await opens('chesscom:1')).toBe('chesscom:1');
    // Nothing slipped in this one, or it is gone.
    expect(await opens('chesscom:4')).toBe('chesscom:2');
    expect(await opens(null)).toBe('chesscom:2');
    await saveWonBack('chesscom:2', true);
    expect(await opens(null)).toBe('chesscom:1');
    await saveWonBack('chesscom:1', true);
    expect(await opens(null)).toBe('chesscom:2');
    await db.games.clear();
    expect(await opens('chesscom:1')).toBeUndefined();
  });
});

/** A pretend Stockfish: a score (side to move's view) and a line after the moves so far. */
class ScriptedWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  private moves = '';
  constructor(private readonly table: Record<string, { cp: number; pv: string }>) {}
  private send(data: string) {
    setTimeout(() => this.onmessage?.({ data } as MessageEvent), 0);
  }
  postMessage(cmd: string) {
    if (cmd === 'uci') this.send('uciok');
    else if (cmd === 'isready') this.send('readyok');
    else if (cmd.startsWith('position fen ')) this.moves = cmd.split(' moves ')[1] ?? '';
    else if (cmd.startsWith('go')) {
      const hit = this.table[this.moves]!;
      this.send(`info depth 16 score cp ${hit.cp} pv ${hit.pv}`);
      this.send(`bestmove ${hit.pv.split(' ')[0]}`);
    }
  }
  terminate() {}
}
const script = (table: Record<string, { cp: number; pv: string }>) =>
  setPuzzleEngine(new Engine({ createWorker: () => new ScriptedWorker(table) }));

/** White has two queens against a rook. */
const QUEENS = '3rk3/8/8/8/8/8/3Q4/3QK3 w - - 0 1';
const turn = (fen: string, over: Partial<WinTurn> = {}): WinTurn => ({
  fen,
  history: { fen, moves: [] },
  bestUci: 'd2d8',
  win: 95,
  ...over,
});

describe('playing a won position on (D-525)', () => {
  afterEach(() => setPuzzleEngine(null));

  it('starts with a look at the position itself', async () => {
    script({ '': { cp: 900, pv: 'd2d8 e8d8' } });
    const first = await firstTurn(QUEENS);
    expect(first).toMatchObject({ fen: QUEENS, bestUci: 'd2d8' });
    expect(first.win).toBeGreaterThan(90);
  });

  it('answers a move that keeps the win, and knows what comes next', async () => {
    script({ d2e2: { cp: -500, pv: 'e8f8 d1d8' } });
    const a = await holdWin(turn(QUEENS), 'd2e2');
    expect(a).toMatchObject({ holds: true, why: [], reply: 'e8f8' });
    expect(a.next).toMatchObject({
      history: { fen: QUEENS, moves: ['d2e2', 'e8f8'] },
      bestUci: 'd1d8',
      win: a.win,
    });
    // The clock of the fifty moves goes on.
    expect(a.next!.fen).toBe('3r1k2/8/8/8/8/8/4Q3/3QK3 w - - 2 2');
  });

  it('asks again when the line of the engine ends with its reply', async () => {
    script({ d2e2: { cp: -500, pv: 'e8f8' }, 'd2e2 e8f8': { cp: 500, pv: 'd1d8' } });
    expect((await holdWin(turn(QUEENS), 'd2e2')).next!.bestUci).toBe('d1d8');
  });

  it('says so when the win slips, and why', async () => {
    script({ d2d3: { cp: 0, pv: 'd8d3 d1d3' } });
    const a = await holdWin(turn(QUEENS), 'd2d3');
    expect(a).toMatchObject({ holds: false, win: 50, reply: null, next: null });
    expect(a.why.at(-1)).toBe('Your winning chance goes from 95% to 50%.');
  });

  it('still counts as winning at 70%, and always with the move of the engine', async () => {
    // 71% and 69%.
    script({ d2e2: { cp: -243, pv: 'e8f8 d1d8' }, d2f2: { cp: -217, pv: 'e8e7 f2f5' } });
    expect((await holdWin(turn(QUEENS), 'd2e2')).holds).toBe(true);
    expect((await holdWin(turn(QUEENS), 'd2f2')).holds).toBe(false);
    expect((await holdWin(turn(QUEENS, { bestUci: 'd2f2' }), 'd2f2')).holds).toBe(true);
  });

  it('takes the worse of two scores for the move from the game (D-083)', async () => {
    script({ d2e2: { cp: -500, pv: 'e8f8 d1d8' } });
    const a = await holdWin(turn(QUEENS), 'd2e2', 55);
    expect(a).toMatchObject({ holds: false, win: 55 });
    expect(a.why[0]).toBe('Q2e2+ is the move you played in the game.');
    expect(a.why.at(-1)).toBe('Your winning chance goes from 95% to 55%.');
  });

  it('ends with checkmate, and knows the draws of the rules', async () => {
    const mate = turn('6k1/5ppp/8/8/8/8/8/3RK3 w - - 0 1');
    expect(await holdWin(mate, 'd1d8')).toMatchObject({ holds: true, win: 100, next: null });

    const stale = turn('7k/8/5K2/6Q1/8/8/8/8 w - - 0 1');
    expect(await holdWin(stale, 'g5g6')).toMatchObject({
      holds: false,
      why: ['Qg6 is stalemate, so the game is a draw.'],
    });

    // The queen goes from d2 to e2 and back, and the king from e8 to f8 and back.
    const moves = ['d2e2', 'e8f8', 'e2d2', 'f8e8', 'd2e2', 'e8f8'];
    const again = {
      ...turn('3r1k2/8/8/8/8/8/4Q3/3QK3 w - - 6 4'),
      history: { fen: QUEENS, moves },
    };
    script({ [[...moves, 'e2d2'].join(' ')]: { cp: 0, pv: 'f8e8 d2d8' } });
    expect(await holdWin(again, 'e2d2')).toMatchObject({
      holds: false,
      win: 50,
      why: ['Ke8 brings the same position for the third time, so the game is a draw.'],
    });
    // Here the player does it.
    const third = {
      ...turn('3rk3/8/8/8/8/8/3Q4/3QK3 w - - 8 5'),
      history: {
        fen: '3rk3/8/8/8/8/8/4Q3/3QK3 b - - 0 1',
        moves: [...moves.slice(1), ...moves.slice(2, 4)],
      },
    };
    expect(await holdWin(third, 'd2e2')).toMatchObject({
      holds: false,
      why: ['Q2e2+ brings the same position for the third time, so the game is a draw.'],
    });

    const bare = turn('8/8/8/8/8/1k6/1p6/K1B5 w - - 0 1');
    expect((await holdWin(bare, 'c1b2')).why).toEqual([
      'After Bxb2 nobody can give mate, so the game is a draw.',
    ]);
  });
});
