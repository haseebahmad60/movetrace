import { beforeEach, describe, expect, it } from 'vitest';
import { pliesFromPgn, type Game } from '@movetrace/core';
import { db } from '../src/data/db';
import { analyzeGames } from '../src/engine/analyze';
import { loadGameRows } from '../src/progress/stats';
import { Engine, EngineError, type WorkerLike } from '../src/engine/engine';

type Mode = 'ok' | 'silent' | 'hang-on-go' | 'crash-on-go' | 'junk';

/** A pretend Stockfish worker that answers UCI commands, or misbehaves on purpose. */
class FakeWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: ((e: MessageEvent) => void) | null = null;
  terminated = false;
  gos = 0;

  constructor(
    private readonly mode: Mode,
    /** For crash-on-go / hang-on-go: how many searches work before it breaks. */
    private readonly okSearches = 0,
  ) {}

  private send(data: unknown) {
    setTimeout(() => {
      if (!this.terminated) this.onmessage?.({ data } as MessageEvent);
    }, 1);
  }

  postMessage(cmd: string) {
    if (this.terminated || this.mode === 'silent') return;
    if (cmd === 'uci') this.send('uciok');
    else if (cmd === 'isready') this.send('readyok');
    else if (cmd.startsWith('go')) {
      this.gos++;
      const broken = this.gos > this.okSearches;
      if (this.mode === 'hang-on-go' && broken) return;
      if (this.mode === 'crash-on-go' && broken) {
        setTimeout(() => this.onerror?.({ message: 'RuntimeError: unreachable' } as ErrorEvent), 1);
        return;
      }
      if (this.mode === 'junk') {
        this.send({ not: 'a string' });
        this.send('info string garbage');
      }
      this.send('info depth 10 score cp 20 pv e2e4 e7e5 g1f3');
      this.send('bestmove e2e4 ponder e7e5');
    }
  }

  terminate() {
    this.terminated = true;
  }
}

const fast = { initTimeoutMs: 100, moveTimeoutMs: 100 };
const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('Engine', () => {
  it('reports each depth while it searches, for the live view', async () => {
    const e = new Engine({ ...fast, createWorker: () => new FakeWorker('ok') });
    const seen: { depth: number; pv: string[] }[] = [];
    const r = await e.analyze(FEN, 10, (p) => seen.push({ depth: p.depth, pv: p.pv }));
    expect(seen).toEqual([{ depth: 10, pv: ['e2e4', 'e7e5', 'g1f3'] }]);
    expect(r.bestUci).toBe('e2e4');
    e.terminate();
  });

  it('passes stop on to the worker', async () => {
    const w = new FakeWorker('hang-on-go');
    const sent: string[] = [];
    const post = w.postMessage.bind(w);
    w.postMessage = (c: string) => {
      sent.push(c);
      post(c);
    };
    const e = new Engine({ ...fast, createWorker: () => w });
    await e.whenReady();
    e.stop();
    expect(sent).toContain('stop');
    e.terminate();
  });

  it('analyzes and keeps the principal variation', async () => {
    const e = new Engine({ ...fast, createWorker: () => new FakeWorker('ok') });
    const r = await e.analyze(FEN, 10);
    expect(r).toEqual({ eval: { cp: 20 }, bestUci: 'e2e4', pv: ['e2e4', 'e7e5', 'g1f3'] });
  });

  it('ignores messages that are not UCI text', async () => {
    const e = new Engine({ ...fast, createWorker: () => new FakeWorker('junk') });
    expect((await e.analyze(FEN, 10)).bestUci).toBe('e2e4');
  });

  it('times out when the worker never starts', async () => {
    const w = new FakeWorker('silent');
    const e = new Engine({ ...fast, createWorker: () => w });
    await expect(e.whenReady()).rejects.toBeInstanceOf(EngineError);
    await expect(e.analyze(FEN, 10)).rejects.toThrow(/did not answer/);
    expect(w.terminated).toBe(true);
    expect(e.dead).toBe(true);
  });

  it('times out a search that hangs, and rejects later calls', async () => {
    const e = new Engine({ ...fast, createWorker: () => new FakeWorker('hang-on-go') });
    const err = await e.analyze(FEN, 10).catch((x: unknown) => x);
    expect(err).toBeInstanceOf(EngineError);
    expect((err as EngineError).recoverable).toBe(true);
    await expect(e.analyze(FEN, 10)).rejects.toBeInstanceOf(EngineError);
  });

  it('rejects the waiting search when the worker crashes', async () => {
    const e = new Engine({ ...fast, createWorker: () => new FakeWorker('crash-on-go') });
    await expect(e.analyze(FEN, 10)).rejects.toThrow(/crashed: RuntimeError/);
  });

  it('rejects at once when the worker cannot be created', async () => {
    const e = new Engine({
      ...fast,
      createWorker: () => {
        throw new Error('no WebAssembly');
      },
    });
    await expect(e.analyze(FEN, 10)).rejects.toThrow(/could not start/);
  });
});

function game(id: string): Game {
  return {
    id: `chesscom:${id}`,
    platform: 'chesscom',
    platformGameId: id,
    account: 'tester',
    url: `https://www.chess.com/game/live/${id}`,
    pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *',
    playedAt: Date.UTC(2026, 10, 1),
    timeClass: 'rapid',
    timeControl: '600',
    color: 'white',
    result: 'win',
    opponent: 'someone',
    playerRating: null,
    opponentRating: null,
    openingEco: null,
  };
}

describe('analyzeGames', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('replaces a crashed engine and finishes every game', async () => {
    const games = ['1', '2', '3', '4'].map(game);
    let made = 0;
    // The first engine crashes on its 10th search; later engines work.
    const createEngine = () =>
      new Engine({
        ...fast,
        createWorker: () =>
          made++ === 0 ? new FakeWorker('crash-on-go', 9) : new FakeWorker('ok'),
      });
    const p = await analyzeGames(games, { poolSize: 1, createEngine });
    // The tactics are named here, so the home page has nothing left to do (D-322).
    const [analysis, keys] = await Promise.all([
      db.analyses.get(games[0]!.id),
      db.gameKeys.get(games[0]!.id),
    ]);
    expect(keys!.tactics).toMatchObject({ analyzedAt: analysis!.analyzedAt });
    expect(p).toMatchObject({ done: 4, total: 4, failed: 0 });
    expect(made).toBe(2);
    expect(await db.analyses.count()).toBe(4);
    // The principal variation is stored with each position.
    expect((await db.analyses.get('chesscom:1'))!.positions[0]!.pv).toEqual([
      'e2e4',
      'e7e5',
      'g1f3',
    ]);
  });

  it('finishes a game that ended before the first move (D-196)', async () => {
    const createEngine = () => new Engine({ ...fast, createWorker: () => new FakeWorker('ok') });
    const p = await analyzeGames([{ ...game('1'), pgn: '[Result "1-0"]\n\n1-0' }], {
      poolSize: 1,
      createEngine,
    });
    expect(p).toMatchObject({ done: 1, failed: 0, mistakes: 0 });
    expect((await db.analyses.get('chesscom:1'))!.positions).toHaveLength(1);
  });

  it('marks a game failed after two broken engines, and keeps going', async () => {
    const games = ['1', '2'].map(game);
    let made = 0;
    // Engines 1 and 2 hang on their first search (game 1 fails twice), engine 3 works.
    const createEngine = () =>
      new Engine({
        ...fast,
        createWorker: () => (made++ < 2 ? new FakeWorker('hang-on-go') : new FakeWorker('ok')),
      });
    const p = await analyzeGames(games, { poolSize: 1, createEngine });
    expect(p.done).toBe(2);
    expect(p.failed).toBe(1);
    expect(p.failures[0]).toMatchObject({ gameId: 'chesscom:1' });
    expect(p.failures[0]!.message).toMatch(/did not answer/);
    expect(await db.analyses.get('chesscom:2')).toBeDefined();
  });

  it('does not hang when no engine can start', async () => {
    const games = ['1', '2', '3'].map(game);
    const createEngine = () =>
      new Engine({ ...fast, createWorker: () => new FakeWorker('silent') });
    const p = await analyzeGames(games, { poolSize: 2, createEngine });
    expect(p).toMatchObject({ done: 3, failed: 3 });
    expect(p.failures[0]!.message).toMatch(/did not answer/);
  });

  it('stops at once when aborted, keeping finished games', async () => {
    const games = ['1', '2', '3'].map(game);
    const abort = new AbortController();
    const createEngine = () => new Engine({ ...fast, createWorker: () => new FakeWorker('ok') });
    const p = await analyzeGames(games, {
      poolSize: 1,
      createEngine,
      signal: abort.signal,
      onProgress: (x) => {
        if (x.done === 1) abort.abort();
      },
    });
    expect(p.done).toBe(1);
    expect(p.failed).toBe(0);
    expect(await db.analyses.count()).toBe(1);
  });

  it('respects the engine count', async () => {
    let made = 0;
    const createEngine = () => {
      made++;
      return new Engine({ ...fast, createWorker: () => new FakeWorker('ok') });
    };
    await analyzeGames(['1', '2', '3', '4', '5'].map(game), {
      poolSize: 2,
      createEngine,
    });
    expect(made).toBe(2);
  });
});

describe('the two steps of an analysis (D-524)', () => {
  it('saves the scores of the full depth where the quick look saw a change', async () => {
    const plies = pliesFromPgn(game('1').pgn);
    const fens = [...plies.map((p) => p.fenBefore), plies.at(-1)!.fenAfter];
    const searched: string[] = [];
    /** 3. Bb5, White's move from position 4 to 5, loses a piece. The full depth sees more. */
    const createWorker = (): WorkerLike => {
      let position = 0;
      return {
        onmessage: null,
        onerror: null,
        terminate() {},
        postMessage(cmd: string) {
          const reply = (data: string) =>
            setTimeout(() => this.onmessage?.({ data } as MessageEvent));
          if (cmd === 'uci') reply('uciok');
          else if (cmd === 'isready') reply('readyok');
          else if (cmd.startsWith('position fen ')) {
            const [fen, moves] = cmd.slice('position fen '.length).split(' moves ');
            position = fens.indexOf(fen!) + (moves?.split(' ').length ?? 0);
          } else if (cmd.startsWith('go depth ')) {
            const depth = Number(cmd.slice('go depth '.length));
            searched.push(`${position}@${depth}`);
            const cp = position < 5 ? 20 : depth === 14 ? -400 : -300;
            // UCI scores are from the side to move.
            const [score, best] = position % 2 ? [-cp, 'h7h6'] : [cp, 'a2a3'];
            reply(`info depth ${depth} score cp ${score} pv ${best}`);
            reply(`bestmove ${best}`);
          }
        },
      };
    };
    await db.delete();
    await db.open();
    await analyzeGames([game('1')], {
      poolSize: 1,
      createEngine: () => new Engine({ createWorker }),
    });
    expect(searched.slice(0, 7)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => `${i}@11`));
    // The score fell further, so 3... a6 seems to change something too.
    // At the end, the mistake's position once more, for its number of good moves (D-550).
    expect(searched.slice(7)).toEqual(['4@14', '5@14', '6@14', '4@14']);
    const { depth, positions } = (await db.analyses.get('chesscom:1'))!;
    expect(depth).toBe(14);
    expect(positions[5]!.eval).toEqual({ cp: -400 });
    expect((await db.mistakes.toArray()).map((m) => m.playedSan)).toEqual(['Bb5']);
  });
});

describe('games that repeat a position (D-274)', () => {
  const PGN = '1. e4 e5 2. Nf3 Nf6 3. Ng1 Ng8 4. Nf3 Nf6 5. Ng1 Ng8 1/2-1/2';
  const repeated = { ...game('r'), pgn: PGN };

  it('tells the engine the earlier moves, and scores the drawn end itself', async () => {
    const sent: string[] = [];
    const createEngine = () => {
      const w = new FakeWorker('ok');
      const post = w.postMessage.bind(w);
      w.postMessage = (c: string) => {
        if (c.startsWith('position')) sent.push(c);
        post(c);
      };
      return new Engine({ ...fast, createWorker: () => w });
    };
    await db.games.put(repeated);
    await analyzeGames([repeated], { poolSize: 1, createEngine });
    expect(sent).toHaveLength(10); // not the final position
    expect(sent[0]).toBe(`position fen ${FEN}`);
    expect(sent[4]).toMatch(/^position fen \S+ w KQkq - 0 2 moves g1f3 g8f6$/);
    const a = (await db.analyses.get(repeated.id))!;
    expect(a.positions.at(-1)).toEqual({
      eval: { cp: 0 },
      bestUci: null,
      pv: [],
      draw: 'repetition',
    });
    expect(a.history).toBe(true);
  });

  it('offers a new analysis only for older analyses of such games', async () => {
    const other = { ...game('o'), pgn: '1. e4 e5 *' };
    await db.games.bulkPut([repeated, other]);
    const createEngine = () => new Engine({ ...fast, createWorker: () => new FakeWorker('ok') });
    await analyzeGames([repeated, other], { poolSize: 1, createEngine });
    const again = async () => (await loadGameRows()).filter((r) => r.recheck).map((r) => r.game.id);
    expect(await again()).toEqual([]);
    await db.analyses.toCollection().modify((a) => {
      delete a.history;
      a.analyzedAt = 1;
    });
    expect(await again()).toEqual([repeated.id]);
  });
});
