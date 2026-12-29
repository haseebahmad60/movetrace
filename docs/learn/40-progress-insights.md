# 40. Progress insights

Decisions D-110 to D-112. Since D-150 the views Opponents and Explore are called Tutor and Insights; note 46 covers what changed. Since D-390 Trends starts with your rating, and Practice also shows results; note 85 covers that.

## What it does

The Progress page has four views.

1. **Trends**: your rating, and your last games against the ones before.
2. **Opponents**: you next to the people you played, in the same games.
3. **Explore**: pick a measure and split it, like "errors by time left".
4. **Practice**: level, daily goal, streak, how many mistakes you have learned, achievements.

## How it works, step by step

**1. Facts (`gameFacts` in packages/core/src/game-facts.ts)**

1. The analysis saved an engine score for every position. So the moves of both players can be judged. Before this we only looked at yours.
2. For each move it notes: whose move, phase, piece, accuracy, was it an error, clock left, seconds spent.
3. It also notes chances. If the move before was an error, did this move keep the gain?
4. It doesn't replay the game, because chess.js is slow. The engine's move is "e2e4" and the PGN says "e4". `isSameMove` compares them with the saved board.

**2. Ratios (`compareRatios` in packages/core/src/chess-insights.ts)**

1. Every number is a sum divided by a count, like 6 errors in 200 moves.
2. To compare two ratios, each game gets one number: how much it pushes the difference up or down.
3. The spread of those numbers tells how big a random difference usually is. This is the standard error.
4. The page says "clear" only when the difference is more than 2.5 times that.

**3. Opponents (`peerReport`)**

1. Keep games where the two ratings are within 100 points.
2. Work out each row for you and for them, then compare as above.
3. The sentence at the top names the clearest gaps.

**4. Loading (`loadGameFacts` in apps/web/src/progress/facts.ts)**

The facts of a game stay in memory. When one more game is analyzed, only that game is read.

## Files to read, in order

1. `packages/core/src/trends.ts`: `windowFor`, then `improvementReport`.
2. `packages/core/src/game-facts.ts`, then `game-facts.test.ts`.
3. `compareRatios`, `insight` and `peerReport` in `chess-insights.ts`, then its test.
4. `apps/web/src/progress/facts.ts`, then `ProgressPage.tsx`.
5. `TutorReport.tsx`, `InsightExplorer.tsx`, `TrendChart.tsx`.

## Common mistakes

- **Counting moves as independent.** One bad day gives twenty bad moves. The test "is not fooled by many moves in few games" shows how often the naive way is wrong.
- **Inventing a benchmark.** "Players at 1500 score 80%" sounds good, but from another site or another engine it means nothing next to our numbers.
- **Showing the same thing twice.** We left out "lost positions saved" on the Opponents view. Your saves are exactly their failed wins, so it would repeat the row above it.
- **Reading a cause into it.** You may err more with 10 seconds left because the positions are harder too.

## Try this

1. Set `CLEAR_SE` to 1. How many groups are suddenly "clear"? Would you trust them?
2. Set `PEER_RATING_GAP` to 25 and look at how many games are left.
3. Add a split "day of the week" to `DIMENSIONS`. You need a group list and one case in `gameKey`.
