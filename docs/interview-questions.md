# Interview questions

Questions an interviewer could ask about this project, with short model answers that point to the real code. Grows with every feature. Say the answers in your own words; don't memorize them.

## Architecture

**Q: Why a monorepo instead of separate repos for the web app and API?**
The chess logic is shared by the web app, the API, the Web Worker and later a mobile app. In one repo, `packages/core` is linked into each app with `workspace:*`, so a change to core and the code using it land in one commit and CI tests them together. Separate repos would need publishing core to npm and keeping versions in sync. See `pnpm-workspace.yaml`, `apps/web/package.json`, and docs/learn/01-monorepo.md.

**Q: Why does packages/core export TypeScript source instead of built JavaScript?**
It removes a build step and a stale-`dist` class of bugs. The cost is that every consumer must compile TypeScript, which ours do (Vite and tsup). Decision D-005, and `packages/core/package.json` `exports`.

**Q: How is the API structured so it's testable?**
`buildApp()` in `apps/api/src/app.ts` creates the Fastify app without listening on a port. `server.ts` calls it and then `listen()`. Tests call `buildApp()` and use `app.inject()` to send fake requests, no network involved. See `apps/api/test/health.test.ts`.

**Q: Why does chess analysis run in the browser and not on your server?**
Engine analysis is the expensive part: about 8,000 positions per 100 games. On a server, that cost grows with every user. In the browser it's free for us, it scales with users automatically (each brings their own CPU), and games never leave the device. The trade-offs: weaker engine than a server could run (lite network, depth 14), speed depends on the user's laptop, and results start in one browser until synced. See `apps/web/src/engine/analyze.ts` and decision D-012.

**Q: Walk me through what happens when a user presses Analyze.**
`GamesPage` calls `analyzeGames()` with the unanalyzed games. It starts one Stockfish Web Worker per core minus one. Each worker loop takes the next game, replays its PGN with chess.js (`pliesFromPgn`), asks the engine for an eval and best move in every position (`Engine.analyze`, UCI over `postMessage`), runs `findMistakes` from core, and saves evals and mistakes in one Dexie transaction. Progress callbacks update React state, and `useLiveQuery` refreshes the tables as rows land.

**Q: Why put the classifier in a shared package?**
It's pure logic with no browser or Node dependencies, so the same code can run in the web app now, in the API if we ever re-check results, and in a React Native app later. It also makes it the easiest part to test: 80+ unit tests run in about a second.

## Algorithms and chess logic

**Q: How do you decide a move was a blunder?**
Convert the engine's eval before and after the move to the mover's point of view, turn each into a win percentage with a logistic curve, and measure the drop. 30+ points is a blunder, 20+ a mistake, and going from 70%+ to under 55% is a missed win. Positions already decided (beyond +/-6) are skipped. `packages/core/src/classify.ts`, decisions D-010 and D-011.

**Q: Why win probability instead of centipawns?**
Because the same material loss matters differently depending on the position. Going from +9 to +7 changes almost nothing; going from +0.5 to -1.5 decides the game. The logistic curve is flat at the ends and steep in the middle, so the drop in win chance captures that. `winPercent` in `packages/core/src/eval.ts`.

**Q: How do you detect a fork?**
Replay the mistake, play the opponent's best reply, then check whether the piece that moved attacks two or more of our pieces that are each worth more than it (or the king), using chess.js's `attackers()`. It's a one-move heuristic, not a full tactical proof. `isFork` in `packages/core/src/motifs.ts`.

## API design

**Q: How do you handle configuration and secrets?**
Environment variables, validated once at startup with a Zod schema in `apps/api/src/config.ts`. If something is missing or invalid, the server refuses to start with a clear error instead of failing later. Real values live in `.env` (git-ignored); only `.env.example` is committed.

## Testing

**Q: What did you test first, and why?**
`positionKey` in `packages/core`. It's pure (same input, same output, no I/O), so it's the easiest thing to test well, and the deja vu feature depends on it being exactly right. The tests cover the normal case, same position on different moves, side to move and castling rights mattering, odd whitespace, and invalid input. See `packages/core/test/position-key.test.ts`.

**Q: How do you test code that waits and retries over the network without making tests slow or flaky?**
Dependency injection. `PoliteFetcher` takes `fetchFn`, `sleep` and `now` as options. Tests pass a fake fetch that returns canned responses and a fake clock where `sleep` just moves a counter forward. So "retry after 1 s, then 2 s" is checked exactly and instantly. `packages/core/test/rate-limit.test.ts`.

**Q: Where did your test data come from?**
Real games from the test account, with the opponents' usernames replaced, in `packages/core/test/fixtures/chesscom-month.json`. Real data catches format details (clock comments, result strings) that made-up data would miss.

## Performance

**Q: How do you keep the UI responsive during analysis?**
Stockfish runs in Web Workers, separate threads from the page. The page only sends short text commands and receives short replies, so the main thread is almost idle. Saving uses IndexedDB, which is asynchronous too.

**Q: How did you make 100 games fit in 15 minutes?**
Measured first: depth 14 costs about 200 ms per position on one core. 100 rapid games are about 8,000 positions, so one engine would need about 27 minutes. Games are independent, so a pool of engines (one per core minus one) divides that. The browser benchmark `apps/web/scripts/benchmark.mjs` checks the real number; the result is in docs/progress.md.

**Q: How does the import respect Chess.com's rate limits?**
All requests go through one `PoliteFetcher`: a promise-chain queue so only one request is in flight, a minimum gap of 250 ms, and exponential backoff on 429 and 5xx. `packages/core/src/rate-limit.ts`.

## Deployment and DevOps

**Q: What does your CI pipeline do?**
On every push and pull request: install with a frozen lockfile, lint, format check, typecheck, test, build. Any failure stops the job. See `.github/workflows/ci.yml` and docs/learn/03-ci.md.

**Q: Why `--frozen-lockfile` in CI?**
It makes the install fail if `package.json` and `pnpm-lock.yaml` disagree. So CI tests exactly the dependency versions that were committed, not whatever is newest today.

**Q: Why does the web app need special headers (COOP/COEP)?**
Multi-threaded Stockfish uses `SharedArrayBuffer`, which browsers only allow on "cross-origin isolated" pages, to defend against Spectre-style timing attacks. Those two headers turn isolation on. They're set in `apps/web/public/_headers` for Cloudflare Pages and in `apps/web/vite.config.ts` for the dev server.

## Trade-offs

**Q: Why TypeScript 6 when 7 is out?**
typescript-eslint doesn't support 7 yet, and type-aware lint rules were worth more than faster type checks. Decision D-006.

## Bugs worth telling

**Q: Tell me about a bug you found.**
During the 100-game benchmark the live "mistakes found" counter went down (3, then 1). The code was `progress.mistakes += await analyzeGame(...)` inside each of three parallel worker loops. JavaScript reads `progress.mistakes` before the `await`, so each loop added its result to a stale total and overwrote the others. It's a classic lost-update race, the same thing that happens with two database transactions doing read-modify-write. Fix: await first into a local variable, then add (`apps/web/src/engine/analyze.ts`). The saved mistakes were always correct; only the display was wrong.

## What would you do differently

(Filled in as the project goes.)
