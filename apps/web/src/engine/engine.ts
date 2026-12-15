import { parseBestMove, parseInfo, toWhiteView, type Eval } from '@movetrace/core';

export const ENGINE_URL = '/engine/stockfish-19-lite-single.js';

export interface EngineResult {
  /** White's point of view. */
  eval: Eval;
  bestUci: string | null;
}

/**
 * One Stockfish engine running in its own Web Worker.
 *
 * The worker speaks UCI: we post text commands, it posts back text lines.
 * analyze() sends "position" + "go", collects "info" lines, and resolves on "bestmove".
 * Calls are queued, so a second analyze() waits for the first to finish.
 */
export class Engine {
  private readonly worker: Worker;
  private lineHandler: ((line: string) => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly ready: Promise<void>;

  constructor(url = ENGINE_URL) {
    this.worker = new Worker(url);
    this.worker.onmessage = (e: MessageEvent<string>) => this.lineHandler?.(String(e.data));
    this.ready = this.waitFor('uciok', ['uci']).then(() =>
      this.waitFor('readyok', ['setoption name Hash value 16', 'isready']).then(() => undefined),
    );
  }

  /** Sends commands and resolves when a line starting with `token` arrives. */
  private waitFor(token: string, commands: string[]): Promise<string> {
    return new Promise((resolve) => {
      this.lineHandler = (line) => {
        if (line.startsWith(token)) resolve(line);
      };
      for (const c of commands) this.worker.postMessage(c);
    });
  }

  /** Tells the engine a new game starts, so it clears its hash table. */
  newGame(): Promise<void> {
    return this.enqueue(() => this.waitFor('readyok', ['ucinewgame', 'isready']).then(() => {}));
  }

  analyze(fen: string, depth: number): Promise<EngineResult> {
    return this.enqueue(
      () =>
        new Promise<EngineResult>((resolve) => {
          let last: Eval | null = null;
          this.lineHandler = (line) => {
            const info = parseInfo(line);
            if (info) last = info.score;
            const best = parseBestMove(line);
            if (best === undefined) return;
            // With no legal move Stockfish still sends "score mate 0" (checkmate)
            // or "score cp 0" (stalemate) first, so `last` is normally set.
            resolve({ eval: toWhiteView(last ?? { cp: 0 }, fen), bestUci: best });
          };
          this.worker.postMessage(`position fen ${fen}`);
          this.worker.postMessage(`go depth ${depth}`);
        }),
    );
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(() => this.ready).then(job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  terminate() {
    this.worker.terminate();
  }
}
