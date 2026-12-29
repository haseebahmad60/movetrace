# 109. One set of engine numbers

Decision D-551. Read notes 26 (the game review) and 91 (a reviewed game counts) first.

## What it does

A move has the same numbers on every page. The review shows the analysis that also made your accuracy, your mistakes and your puzzles.

## What was wrong

There were two scans of the same game. The review asked for two lines per position, the analysis for one. Stockfish doesn't give exactly the same score twice when it searches in another way. So a move could be a mistake on one page and an inaccuracy on the other.

## How it works, step by step

1. `loadReview` reads the row in `analyses`.
2. `usable` checks it: the right depth, the engine's lines are there, and the engine knew about repeated positions.
3. If it is usable, no position is scanned again.
4. If not, `scan` analyzes the game. It uses `scanGame`, the same function as the analysis of many games, and saves with `saveAnalysis`. So the game now counts everywhere.
5. "Brilliant" and "great" need the second-best move. `needsSecond` picks the few moves where that matters: you played the best move, it was no recapture, and the game was still open.
6. `secondBest` asks at depth 11 first. Only if the second move looks much worse does it look again at depth 14.
7. The answers are saved in `gameReviews` with the time of the analysis (`analyzedAt`). If the game is analyzed again, the times differ, and the answers are made again.

## One game, many engines

The analysis of many games gives each engine its own game. A review has only one game, so the engines share its positions. `openPool` in `engine/pool.ts` does that. You call `pool.run(job)`, and the next free engine takes it. If an engine crashes, the pool starts a new one and repeats the job.

## Files to read, in this order

1. `apps/web/src/engine/review.ts`: `loadReview`, `usable`, `scan`, `secondBest`
2. `apps/web/src/engine/pool.ts`
3. `packages/core/src/scan-game.ts`: the option `parallel`
4. `packages/core/src/review.ts`: `needsSecond`, `gapToSecond`
5. `apps/web/test/review.test.ts`

## Behind the scenes

- **A cache needs a way to know that it is old.** Here it is `analyzedAt`. It is cheaper than comparing all positions.
- **What if both run at once?** If an analysis of all games finishes this game first, `saveAnalysis` keeps that one, and the review uses it.
- **What if saving fails?** The review opens anyway, and the error is reported.

## Common mistakes

- Two functions that do "almost the same" scan. They drift apart, and the numbers with them.
- Keeping copies of data and hoping that they stay equal. One place owns the number, and the others read it.

## Try this

1. Review a game that is analyzed. Watch how short the progress bar is. Then reload the page.
2. Make `usable` always return `false`. Which tests fail?
