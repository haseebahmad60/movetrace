# 91. A reviewed game counts as analyzed

> Since D-551 there is only one scan. The review reads the saved analysis or makes it, so `countReview` and `old-reviews.ts` are gone. Read note 109 for how it works now. This note explains the first solution.

Decision D-430. Read notes 06 (the Stockfish worker) and 26 (the game review) first.

## What it does

You open the review of a game that was never analyzed. When it is done, the Games list shows your accuracy for it. Its mistakes and puzzles are there too. You don't need to press "Analyze".

## Why it didn't work before

There are two scans. "Analyze" reads many games and saves them in the table `analyses`. The review reads one game and saves it in `gameReviews`, because it also needs the second-best move. The Games list only looks at `analyses`. So the engine had done the work, but the list didn't know.

## How it works, step by step

1. `analyzeForReview` finishes and saves the review.
2. It calls `countReview`. If the game has an analysis already, nothing happens.
3. `countReview` drops the second-best moves and hands the rest to `saveAnalysis`. The normal analysis uses the same function.
4. `saveAnalysis` finds the mistakes, names the tactics, and saves everything in one transaction. It also puts the game in the sync queue.
5. The Games page watches the database with `useLiveQuery`, so the accuracy appears by itself.

## Files to read, in this order

1. `apps/web/src/engine/analyze.ts`: `analyzeGame`, `saveAnalysis`, `countReview`
2. `apps/web/src/engine/review.ts`: `analyzeForReview`, `countSavedReviews`
3. `apps/web/src/old-reviews.ts`: games reviewed before this change
4. `apps/web/src/progress/stats.ts`: `withScores`, which fills the list
5. `apps/web/test/review.test.ts` and the last test in `e2e/review.spec.ts`

## Behind the scenes

- **Is the number fair?** Yes. Both scans look 14 half-moves ahead, and accuracy only uses the score of the best move. A deep scan looks further, so it never counts here.
- **Why keep an analysis that is there?** Two runs of the engine can differ on close calls. If every review replaced the analysis, a puzzle could disappear just because you looked at the game.
- **Which time does the analysis get?** The time of the review, not of the saving. If you analyzed the game on another device after that, the newer one wins in the sync.
- **What if the game is deleted during the review?** `saveAnalysis` checks inside the transaction that the game is still there. Outside, it could disappear between the check and the save.

## Common mistakes

- Making a second function that saves an analysis. Sooner or later one of them forgets the sync queue.
- Letting an error here stop the review. The review is ready either way, so the error is only reported.

## Try this

1. In `countReview`, remove the first line that asks for an analysis. Which test fails, and why?
2. Review a game, then look at `analyses` and `gameReviews` in the browser's dev tools (Application, IndexedDB). What does only the review have?
