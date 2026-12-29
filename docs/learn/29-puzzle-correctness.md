# 29. Puzzle correctness: step baselines, one length rule, rating scale, safe attempts

> Changed later: the rule for a right answer and the weak spots are now in [note 51](51-honest-numbers-and-recovery.md).

> The length rule in step 4 changed later: see note 50 (D-170).

The Dec 17 audit found four bugs in the puzzle trainer. None of them crashed anything, which is why they lived so long: they just gave wrong answers. Decisions D-057, D-058 and D-059.

## What it does

- Every move of a long puzzle is judged against the position it was played in.
- One function decides how long a puzzle is, and every part of the app uses it.
- Your puzzle rating starts near your game rating, on the same scale as the puzzles.
- Saving an attempt is all or nothing, even with two tabs open.

## How it works, step by step

1. **The first step.** `firstStep(puzzle)` in `apps/web/src/puzzles/puzzles.ts` sets `expectedWin` to the win chance of the best move in the puzzle's start position (the mistake's `winBefore`).
2. **Checking a move.** `isCorrect(step, uci)` asks the engine for the eval after your move and calls `keepsResult(ply, step.expectedWin, eval)` in `packages/core/src/puzzles.ts`. A move passes when it keeps the same outcome bucket (win, draw or loss) as the best move.
3. **The next step.** After the engine's reply, `nextStep` asks the engine about the new position. `continueLine(bestEval, mover, movesDone, maxMoves)` decides whether to go on. It returns the new `expectedWin` (from `stepBaseline`), or `null` when the puzzle is done: enough moves, or plainly won (600 centipawns up with no mate coming). A forced mate always continues.
4. **The length rule.** `maxPuzzleMoves(m)` in `packages/core/src/puzzle-themes.ts`: a mate in the best line runs to the mate, 85%+ gets up to 5 moves, 70%+ gets 2, anything else 1. Themes, the difficulty estimate, XP and achievements all call it. Each attempt saves `moves`, the moves you actually finished.
5. **The rating start.** `startRating(gameRatings)` in `packages/core/src/rating.ts` takes the median of your last 50 game ratings, clamps it to 400 to 3000, and uses RD 250. `loadPuzzleRating` uses it when you have no saved rating yet.
6. **Saving an attempt.** `recordAttempt` opens one Dexie read-write transaction over attempts, reviews, settings, syncQueue, games and mistakes. Inside it: count earlier attempts (is this the first?), add the attempt, update the review schedule, rate it if first, queue the sync rows, work out the XP.

## What happens behind the scenes

The old code kept one `expectedWin` for the whole puzzle. Say you start at 90% and the engine's reply drops the best line to 75%. Your second move was then judged against 90%, and a perfectly good move failed. The opposite also happened.

IndexedDB runs read-write transactions on overlapping tables one at a time, also between tabs. So two tabs that both call `recordAttempt` cannot both see "no earlier attempts". If the browser dies halfway, the transaction rolls back and nothing is half-saved.

## Common mistakes

- Comparing with the first position's eval in later steps (the original bug).
- Checking `ev.mate === null` to mean "no mate". An eval here has either `cp` or `mate`; the other key is missing, so it is `undefined`, not `null`. Use `ev.mate !== undefined`.
- Doing an `await` on something outside Dexie (like the engine) inside a transaction. The transaction closes. Ask the engine first, then open the transaction.

## Files to read, in order

1. `packages/core/src/puzzles.ts`: `keepsResult`, `stepBaseline`, `continueLine`, `puzzleFromMistake`
2. `packages/core/src/puzzle-themes.ts`: `mateLength`, `maxPuzzleMoves`, `estimatePuzzleRating`
3. `packages/core/src/rating.ts`: `startRating`
4. `apps/web/src/puzzles/puzzles.ts`: `firstStep`, `isCorrect`, `nextStep`, `loadPuzzleRating`, `recordAttempt`
5. Tests: `apps/web/test/puzzles.test.ts` (fake engine, concurrent attempts), `packages/core/test/puzzles.test.ts`, `packages/core/test/rating.test.ts`

## Try this

- In `continueLine`, change `WON_ENOUGH_CP` to 300. Which tests fail, and why would players notice?
- Remove the transaction from `recordAttempt` and run the "two tabs" test. It should rate the first attempt twice.
- Work out by hand what `startRating` gives for game ratings 580, 600, 640.
