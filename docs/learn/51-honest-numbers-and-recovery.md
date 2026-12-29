# 51. Honest numbers, and a site that recovers

> Changed later: tactics are now compared with the opponents too, and the home page picks one. See [note 57](57-one-recommendation.md).

Decisions D-190 to D-197. The review behind them is in docs/archive/critical-review.md.

## What it does

1. A puzzle accepts a move only when it is about as good as the best one.
2. A weak spot is named only when you do worse than your opponents.
3. An open tab reloads itself once after the site was updated.
4. Pages load fast with thousands of mistakes.

## How it works, step by step

**Judging a puzzle move** (`judgeMove` in `apps/web/src/puzzles/puzzles.ts`)

1. The engine's own move is right at once. The move from your game is always wrong.
2. For any other move the engine looks at the position after it, at depth 16.
3. `goodAnswer`: it loses less than 10 points of win chance. That is a right answer.
4. If not, `keepsResult`: same result, less than 20 points lost. That is `close`. The page puts the piece back and does not count a miss.
5. Everything else is wrong.

**Weak spots** (`mistakeInsights` in `packages/core/src/insights.ts`)

1. `loadGameFacts` gives every move of both players: phase, clock, and if it was an error.
2. `rates` counts errors per 100 moves on two sides, game by game. For a phase the sides are you and your opponents. For time pressure they are your moves under a minute and your other moves.
3. `isClear` asks if the difference is bigger than chance. If not, nothing is said.

**Recovery after an update** (`apps/web/src/update.ts`)

1. Every page is its own file, like `MistakesPage-a1b2.js`. The code in the name changes with each version.
2. Your open tab knows only the old names. After a deploy that file can be gone.
3. Vite then sends the event `vite:preloadError`. We listen to it.
4. `shouldReload` checks four things: online, no analysis running, and no reload in the last minute.
5. The time of our reload is in `sessionStorage`, so a real error can't cause an endless loop.

## What to read, in this order

1. `packages/core/src/puzzles.ts`: `keepsResult`, `goodAnswer`
2. `apps/web/src/puzzles/puzzles.ts`: `judgeMove`, `nextStep`
3. `packages/core/src/insights.ts`: `rates`, `weakPhases`, `timePressure`
4. `apps/web/src/update.ts`, then `ErrorBoundary.tsx`
5. `apps/web/src/progress/progress.ts`: `loadProgress`
6. `apps/api/src/auth.ts`: `deleteOtherSessions`

## What happens behind the scenes

- The slow page load was found with the browser's profiler. It showed one function, `maxPuzzleMoves`, running thousands of times for a small chip in the header. Guessing would have blamed the database, which needed only about 0.1 seconds.
- Cloudflare Pages sends `index.html` for unknown addresses when there is no `404.html`. That is useful for some apps. Here it turned "file is gone" into "this script is an HTML page".

## Common mistakes

- **A number without a comparison.** "Most of your errors are in the middlegame" is true for almost everyone.
- **Two rules for one question.** The same move was wrong in the review and right in a puzzle.
- **Reloading without a guard.** If the file is really broken, the page would reload forever.
- **Caching `/assets` forever before a 404 exists.** The browser would keep the wrong HTML answer.

## Try changing

- Set the limit in `goodAnswer` to 5 and solve ten puzzles. Which moves are refused now?
- In `compareWeaknesses`, remove `isClear` and look at the Mistakes page. How many weak spots appear?
- Set `RELOAD_GAP_MS` to 0 and think about what happens when a file never loads.
