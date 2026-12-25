# 06. Stockfish in Web Workers

## What it does

Runs the Stockfish chess engine inside your browser to evaluate every position of every game, without freezing the page.

## How it works, step by step

1. `apps/web/scripts/copy-engine.mjs` copies two files from the `stockfish` npm package into `public/engine/`: a JavaScript loader and a `.wasm` file (Stockfish's C++ compiled to WebAssembly). Vite serves `public/` as plain files. This runs before `dev` and `build`.
2. `new Worker('/engine/stockfish-19-lite-single.js')` starts a background thread running that file. The engine lives entirely inside it.
3. The page and the worker only talk by sending messages (`postMessage`). The messages are text in the UCI protocol:
   - page → engine: `uci`, `isready`, `ucinewgame`, `position fen <fen>`, `go depth 11` or `go depth 14` (note 102 says when)
   - engine → page: `uciok`, `readyok`, `info depth 14 score cp 35 ... pv e2e4 ...`, `bestmove e2e4`
4. `Engine.analyze(fen, depth)` sends `position` and `go`, keeps the score from the latest `info` line (parsed by `parseInfo` in core), and resolves its promise when `bestmove` arrives.
5. UCI scores are from the side to move's point of view. `toWhiteView()` flips them when Black is to move, because the rest of core uses White's view.
6. Calls are queued inside `Engine` (same promise-chain trick as `PoliteFetcher`), because one engine can only think about one position at a time.
7. `analyzeGames()` starts a pool of engines, one per CPU core minus one. Each engine loops: take the next game from the shared list, analyze all its positions, save the result, repeat. When the list is empty, all workers are terminated.
8. `analyzeGame()` saves the evals and the mistakes in one Dexie transaction, so a game is never half-saved.

## Why a pool of single-threaded engines

See decision D-012. Games don't depend on each other, so four engines on four cores do about four times the work. A multi-threaded engine needs SharedArrayBuffer, which browsers only allow with the COOP/COEP headers. We set those headers anyway, but the single-threaded build doesn't depend on them.

## Files to read, in this order

1. `packages/core/src/uci.ts` and its test: parsing engine output
2. `apps/web/src/engine/engine.ts`: `Engine`
3. `apps/web/src/engine/analyze.ts`: `analyzeGame`, `analyzeGames`
4. `apps/web/src/pages/GamesPage.tsx`: the Analyze button and progress bar
5. `apps/web/scripts/benchmark.mjs`: the Phase B gate test

## Behind the scenes

- JavaScript in a page runs on one main thread that also handles clicks and drawing. A loop that takes 200 ms there freezes the page for 200 ms. A Worker is a separate thread with its own event loop, so the page stays smooth.
- Workers can't touch the DOM. That's why everything goes through messages.
- WASM runs at close to native speed. The "lite" build uses a smaller neural network (about 1.7 MB instead of 94 MB), so it loads fast but is a bit weaker. Still far stronger than any human.
- `ucinewgame` clears the engine's hash table between games, so results for one game don't depend on which game came before.

## Common mistakes

- Forgetting to flip the score for Black to move.
- Reading `bestmove` from an `info` line, or treating `lowerbound`/`upperbound` scores as final. `parseInfo` skips those.
- Never calling `worker.terminate()`. Each forgotten worker keeps tens of MB of memory.
- Starting one engine per game all at once. Ten games would mean ten workers fighting over four cores.

## Try this

1. Change `QUICK_DEPTH` to 8, rebuild, and rerun the benchmark. How much faster? Do you find fewer mistakes?
2. Force `defaultPoolSize()` to return 1. How does the time change?
3. Open the browser dev tools, Sources tab, and find the Stockfish worker thread while analysis runs.
