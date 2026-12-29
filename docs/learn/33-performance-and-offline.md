# 33. Performance with 2,000 games, the engine benchmark, and offline

Decisions D-068, D-069 and D-070.

## What it does

- Pages other than the Overview are files of their own, so the first screen doesn't wait for them.
- Games and Mistakes show 300 rows with a "show more" button.
- The puzzle queue loads in under a second with 2,000 games.
- A script measures how fast 1, 2 and 3 Stockfish workers are on your machine.
- The app no longer claims to work offline.

## How it works, step by step

1. **Lazy pages.** In `apps/web/src/page-files.tsx`, each page is loaded with an `import('./puzzles/PuzzlesPage')` of its own. Vite turns each `import()` into its own file. (Until December 24, 2026 this was React's `lazy`. Note 94 says why it no longer is.) The main file went from 578 kB to 440 kB.
2. **Puzzle queue.** `loadPuzzleQueue` used to turn every due mistake into a full puzzle (themes, length and difficulty all read the position with chess.js) and then pick 300. Now it picks first using only the weight (the drop in win chance, doubled for deja vu), and builds the 300 it picked. `mateLength` also keeps a bounded cache, since one puzzle asked it up to four times.
3. **Scale test.** `apps/web/test/scale.test.ts` puts 2,000 games and 10,000 mistakes into a fake IndexedDB and times each loader. Times printed in Node on Haseeb's ThinkPad T470 (i5-7200U): overview 0.5 s, clock report 0.2 s, recurring 0.15 s, puzzle queue about 0.8 s. The first deja vu fill takes about 12 s in Node, once; in the browser it runs in a worker and is cached.
4. **Engine benchmark.** `apps/web/scripts/engine-bench.mjs` starts real Stockfish workers in a headless browser and splits 240 positions between them at depth 14. Results on Haseeb's ThinkPad T470 (i5-7200U, 2 cores, 4 threads), the only machine these numbers come from: 1 worker about 10 positions/s, 2 about 15.5, 3 about 18.3.

## Why 3 workers help on a 2-core laptop, but not 3 times

Hyper-threading gives each physical core two threads. Two engines on two cores nearly double the speed. A third engine shares a core with another one, so it adds less (about 18%). The default stays "threads minus one" so the page keeps a thread for itself, and Settings lets you change it.

## Why there is no service worker

Stockfish needs the page to be "cross-origin isolated", which depends on the COOP and COEP headers. A service worker that serves the page from its cache must keep those headers, and must swap to the new version cleanly after each deploy. A broken one can trap users on an old version. That is a feature on its own, so for now the copy says what is true: your data is safe if the connection drops, but the page needs a connection to open.

## Common mistakes

- Measuring in Node and quoting it as browser speed. fake-indexeddb is slower than a real browser; compare numbers between changes, not with users' screens.
- Doing expensive work for every item and then throwing most of it away.
- Turning on more engine workers than threads. They fight for the CPU and each gets slower.

## Files to read, in order

1. `apps/web/src/page-files.tsx` (lazy pages)
2. `apps/web/src/puzzles/puzzle-queue.ts` (`loadPuzzleQueue`)
3. `packages/core/src/puzzle-themes.ts` (`mateLength` cache)
4. `apps/web/test/scale.test.ts`
5. `apps/web/scripts/engine-bench.mjs`

## Try this

- Run the benchmark yourself: build, `pnpm --filter @movetrace/web preview`, then `PW_CHANNEL=msedge node apps/web/scripts/engine-bench.mjs`.
- Run `pnpm --filter @movetrace/web build` and find which file holds chessground.
- Undo the "pick first" change in `loadPuzzleQueue` and run the scale test again.
