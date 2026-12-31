import {
  LINE_LENGTH,
  parseBestMove,
  parseInfoAnyLine,
  toWhiteView,
  type Eval,
  type PositionHistory,
} from '@movetrace/core';
import { playerAsks, playerDone, whenPlayerNeeds } from './player-first';
import { engineSpoke, searchEnds, searchStarts } from './work-clock';

export const ENGINE_URL = '/engine/stockfish-19-lite-single.js';
/** How the engine is named to the player, next to every accuracy number. */
export const ENGINE_NAME = 'Stockfish 19 lite';

/** Loading the WASM file and answering "uci" normally takes under 2 seconds. */
export const INIT_TIMEOUT_MS = 30_000;
/** One position at depth 14 takes well under a second on a laptop; this is a hang guard. */
export const MOVE_TIMEOUT_MS = 60_000;
/** A timeout is counted in this many steps, see `guarded`. */
const STEPS = 10;

export interface EngineResult {
  /** White's point of view. */
  eval: Eval;
  bestUci: string | null;
  /** The engine's main line from this position, in UCI, starting with bestUci. */
  pv: string[];
  /** The second-best move, only when the engine runs with multiPv 2 (game review, D-052). */
  second?: { uci: string; eval: Eval } | null;
}

/** The part of a Web Worker the engine uses, so tests can pass a fake one. */
export interface WorkerLike {
  postMessage(message: string): void;
  terminate(): void;
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  onmessageerror?: ((e: MessageEvent) => void) | null;
}

/** One of the best moves in a position, and the score after it (White's point of view). */
export interface EngineLine {
  uci: string;
  eval: Eval;
}

export type WorkerFactory = () => WorkerLike;

/**
 * Why an engine stopped. `recoverable` means a fresh engine may well succeed (a crash or
 * a hang); the pool then starts a new worker and tries the game again.
 */
export class EngineError extends Error {
  constructor(
    message: string,
    readonly recoverable: boolean,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

export interface EngineOptions {
  createWorker?: WorkerFactory;
  initTimeoutMs?: number;
  moveTimeoutMs?: number;
  /** How many lines to search. 2 for the game review, which needs the second-best move. */
  multiPv?: number;
  /**
   * Who waits for the answers (D-633). While a 'player' engine searches, every 'background'
   * engine rests, and also while the player touches the page. Others take no part in this.
   */
  worksFor?: 'player' | 'background';
}

/**
 * One Stockfish engine running in its own Web Worker.
 *
 * The worker speaks UCI: we post text commands, it posts back text lines.
 * analyze() sends "position" + "go", collects "info" lines, and resolves on "bestmove".
 * Calls are queued, so a second analyze() waits for the first to finish.
 *
 * Every wait has a timeout, and a worker error rejects the waiting call. After any of
 * these the engine is "dead": it terminates its worker and rejects every later call,
 * so nothing waits forever (decision D-039).
 */
export class Engine {
  private readonly worker: WorkerLike;
  private lineHandler: ((line: string) => void) | null = null;
  /** Rejects the call that is waiting right now, if any. */
  private failCurrent: ((err: EngineError) => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly ready: Promise<void>;
  private deadReason: EngineError | null = null;
  private readonly moveTimeoutMs: number;
  private readonly multiPv: number;
  private readonly worksFor: EngineOptions['worksFor'];

  constructor(opts: EngineOptions = {}) {
    this.moveTimeoutMs = opts.moveTimeoutMs ?? MOVE_TIMEOUT_MS;
    this.multiPv = opts.multiPv ?? 1;
    this.worksFor = opts.worksFor;
    const initTimeout = opts.initTimeoutMs ?? INIT_TIMEOUT_MS;
    try {
      this.worker = (opts.createWorker ?? (() => new Worker(ENGINE_URL)))();
    } catch (err) {
      // Some browsers throw right away (no WebAssembly, blocked worker). Act like a dead engine.
      this.worker = { postMessage() {}, terminate() {}, onmessage: null, onerror: null };
      this.kill(new EngineError(`The engine could not start: ${String(err)}`, false));
    }
    this.worker.onmessage = (e: MessageEvent) => {
      engineSpoke();
      // Stockfish only posts strings. Anything else is ignored rather than crashing.
      if (typeof e.data === 'string') this.lineHandler?.(e.data);
    };
    this.worker.onerror = (e) => {
      const message = 'message' in e ? String(e.message ?? '') : '';
      const detail = message ? `: ${message}` : '';
      this.kill(new EngineError(`The engine crashed${detail}`, true));
    };
    this.worker.onmessageerror = () =>
      this.kill(new EngineError('The engine sent a message that could not be read', true));

    this.ready = this.deadReason
      ? Promise.reject(this.deadReason)
      : this.waitFor('uciok', ['uci'], initTimeout, 'start')
          .then(() =>
            this.waitFor(
              'readyok',
              [
                'setoption name Hash value 16',
                ...(opts.multiPv && opts.multiPv > 1
                  ? [`setoption name MultiPV value ${opts.multiPv}`]
                  : []),
                'isready',
              ],
              initTimeout,
              'start',
            ),
          )
          .then(() => undefined);
    // Avoid an "unhandled rejection" warning when nobody calls the engine after a failure.
    this.ready.catch(() => undefined);
  }

  /** True once the engine has failed or been terminated. */
  get dead(): boolean {
    return this.deadReason !== null;
  }

  /** Resolves when the engine answered "readyok", rejects if it can't start. */
  whenReady(): Promise<void> {
    return this.ready;
  }

  /**
   * Sends commands and resolves when a line starting with `token` arrives.
   * Rejects if the engine dies or `timeoutMs` passes first.
   */
  private waitFor(
    token: string,
    commands: string[],
    timeoutMs: number,
    what: string,
  ): Promise<string> {
    return this.guarded(timeoutMs, what, (resolve) => {
      this.lineHandler = (line) => {
        if (line.startsWith(token)) resolve(line);
      };
      for (const c of commands) this.worker.postMessage(c);
    });
  }

  /**
   * Runs one request/response exchange with a timeout. `body` gets a resolve function;
   * the exchange also ends if kill() is called while it waits.
   *
   * The time is counted in steps and not read from a clock. When a phone wakes up after an
   * hour, one step has passed and not sixty minutes, so a paused engine can go on (D-610).
   */
  private guarded<T>(
    timeoutMs: number,
    what: string,
    body: (resolve: (v: T) => void) => void,
  ): Promise<T> {
    if (this.deadReason) return Promise.reject(this.deadReason);
    return new Promise<T>((resolve, reject) => {
      let steps = 0;
      const timer = setInterval(() => {
        if (++steps < STEPS) return;
        this.kill(
          new EngineError(`The engine did not answer within ${timeoutMs / 1000} s (${what})`, true),
        );
      }, timeoutMs / STEPS);
      const finish = () => {
        clearInterval(timer);
        this.lineHandler = null;
        this.failCurrent = null;
      };
      this.failCurrent = (err) => {
        finish();
        reject(err);
      };
      body((v) => {
        finish();
        resolve(v);
      });
    });
  }

  /** Tells the engine a new game starts, so it clears its hash table. */
  newGame(): Promise<void> {
    return this.enqueue(() =>
      this.waitFor('readyok', ['ucinewgame', 'isready'], this.moveTimeoutMs, 'new game').then(
        () => undefined,
      ),
    );
  }

  /**
   * `onInfo` is called with every new depth while the engine searches, so a live view can
   * show the line deepening, the way Lichess does.
   */
  analyze(
    fen: string,
    depth: number,
    onInfo?: (partial: EngineResult & { depth: number }) => void,
    /** The moves that led to `fen`, so the engine knows what would be a repetition (D-274). */
    history?: PositionHistory,
    /** Stop after this many positions, also before `depth`. */
    nodes?: number,
  ): Promise<EngineResult> {
    return this.enqueue(() =>
      this.inTurn(() =>
        this.guarded<EngineResult>(this.moveTimeoutMs, 'analysis', (resolve) => {
          let last: Eval | null = null;
          let pv: string[] = [];
          let second: { uci: string; eval: Eval } | null = null;
          this.lineHandler = (line) => {
            const any = parseInfoAnyLine(line);
            if (any?.multipv === 2 && any.pv.length)
              second = { uci: any.pv[0]!, eval: toWhiteView(any.score, fen) };
            const info = any?.multipv === 1 ? any : null;
            if (info) {
              last = info.score;
              if (info.pv.length) pv = info.pv;
              if (onInfo && info.pv.length)
                onInfo({
                  eval: toWhiteView(info.score, fen),
                  bestUci: info.pv[0]!,
                  pv: info.pv.slice(0, LINE_LENGTH),
                  depth: info.depth,
                });
            }
            const best = parseBestMove(line);
            if (best === undefined) return;
            // With no legal move Stockfish still sends "score mate 0" (checkmate)
            // or "score cp 0" (stalemate) first, so `last` is normally set.
            resolve({
              eval: toWhiteView(last ?? { cp: 0 }, fen),
              bestUci: best,
              pv: !best ? [] : pv[0] === best ? pv.slice(0, LINE_LENGTH) : [best],
              ...(second ? { second } : {}),
            });
          };
          this.search(fen, depth, history, nodes);
        }),
      ),
    );
  }

  /** The `count` best moves of a position, best first. Fewer when there are fewer legal moves. */
  lines(
    fen: string,
    depth: number,
    count: number,
    history?: PositionHistory,
  ): Promise<EngineLine[]> {
    return this.enqueue(() =>
      this.inTurn(() =>
        this.guarded<EngineLine[]>(this.moveTimeoutMs, 'analysis', (resolve) => {
          const lines: EngineLine[] = [];
          this.lineHandler = (line) => {
            const info = parseInfoAnyLine(line);
            if (info?.pv.length)
              lines[info.multipv - 1] = { uci: info.pv[0]!, eval: toWhiteView(info.score, fen) };
            if (parseBestMove(line) === undefined) return;
            this.worker.postMessage(`setoption name MultiPV value ${this.multiPv}`);
            resolve(lines.filter(Boolean));
          };
          this.worker.postMessage(`setoption name MultiPV value ${count}`);
          this.search(fen, depth, history);
        }),
      ),
    );
  }

  /**
   * Runs one search when it is this engine's turn. A background engine that has to stop throws
   * the half answer away and searches again later. That is quick: it remembers what it saw.
   */
  private async inTurn<T>(search: () => Promise<T>): Promise<T> {
    searchStarts();
    const answered = this.worksFor === 'player' ? playerAsks() : undefined;
    try {
      if (this.worksFor !== 'background') return await search();
      for (;;) {
        await this.rest();
        let stopped = false;
        const ignore = whenPlayerNeeds(() => {
          stopped = true;
          this.stop();
        });
        const result = await search().finally(ignore);
        if (!stopped) return result;
      }
    } finally {
      answered?.();
      searchEnds();
    }
  }

  /** Waits until the player needs nothing. Ends at once when the engine is stopped. */
  private rest(): Promise<void> {
    if (this.deadReason) return Promise.reject(this.deadReason);
    return new Promise((resolve, reject) => {
      this.failCurrent = reject;
      void playerDone().then(resolve);
    });
  }

  private search(fen: string, depth: number, history?: PositionHistory, nodes?: number) {
    const moves = history?.moves.length ? ` moves ${history.moves.join(' ')}` : '';
    this.worker.postMessage(`position fen ${moves ? history!.fen : fen}${moves}`);
    this.worker.postMessage(`go depth ${depth}${nodes ? ` nodes ${nodes}` : ''}`);
  }

  /**
   * Asks the engine to stop the current search early. Stockfish then answers "bestmove"
   * with what it has, so the waiting analyze() resolves at once.
   */
  stop() {
    if (!this.deadReason) this.worker.postMessage('stop');
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(() => this.ready).then(job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Stops the worker for good and rejects whatever is waiting. */
  private kill(reason: EngineError) {
    if (this.deadReason) return;
    this.deadReason = reason;
    try {
      this.worker.terminate();
    } catch {
      // Already gone.
    }
    this.failCurrent?.(reason);
  }

  terminate() {
    this.kill(new EngineError('The engine was stopped', false));
  }
}
