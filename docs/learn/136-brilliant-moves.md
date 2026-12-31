# 136: Marking games with a brilliant move

## What it does

1. A game in the list gets a "!!" when you or your opponent played a brilliant move. The mark opens the review at that move (D-645).
2. The filter "With a brilliant move" shows only those games.
3. Insights says how many there are in all (D-646).

## What counts as brilliant

All of these must be true (`maybeBrilliant` and `labelMove` in `packages/core/src/review.ts`):

- It is the engine's best move, and not a known opening move.
- It gives up a knight, bishop, rook or queen (`isSacrifice`).
- You don't stand badly after it, and the game wasn't decided before.
- The second-best move is at least 10 points of win chance worse.

## How it works, step by step

1. The analysis of a game is done. `findBrilliant` goes through the moves and keeps the ones that pass the first three rules. Most games have none, and then it is finished.
2. For the others, `secondBest` asks the engine for the second-best move. First a quick look, then a deeper one if the gap is big.
3. If a gap is there, `reviewGame` gives the final label. It is the same function the review page uses.
4. The result goes into the table `brilliants`, in the same transaction as the analysis.
5. Games analyzed earlier have no row there. `checkBrilliant` finds them when you open Games or Insights, and works through them with one engine, newest first.
6. `withScores` adds the moves to the rows of the Games list.

## The bug that was there first

`isSacrifice` asked the board "who attacks this square?". A king next to a defended queen attacks it, but may not take it. So a plain check with a defended queen was called a sacrifice. In 15 of 38 cases nothing could be taken.

Now it asks for the legal moves that land on that square. This is slower, so the quick question comes first and settles most moves.

## Files to read, in this order

1. `packages/core/src/review.ts`: `isSacrifice`, `needsSecond`, `maybeBrilliant`, `labelMove`
2. `apps/web/src/engine/brilliant.ts`
3. `apps/web/src/engine/analyze.ts`: `analyzeGame`, `saveAnalysis`
4. `apps/web/src/engine/brilliant-check.ts`
5. `apps/web/src/progress/stats.ts`: `brilliantOf`, `brilliantTotals`
6. `apps/web/src/games/GamesPage.tsx`: `Brilliant`, then `apps/web/src/progress/BrilliantMoves.tsx`
7. Tests: `apps/web/test/brilliant.test.ts`, `e2e/brilliant.spec.ts`

## Behind the scenes

- **`analyzedAt` keeps it honest.** Each row says which analysis it belongs to. After a new analysis the old row is ignored and made again.
- **`*plies` is a multi-entry index.** Each ply of the list is an entry of its own, and an empty list has none. So asking the index gives only the games with a brilliant move.
- **The review and the list share answers.** The engine can give slightly different scores for the same position. If both asked for themselves, the list could say "!!" and the review "best move".
- **The answers are saved 50 games at a time.** Every save makes the open list count again.

## Common mistakes

- "Attacked" is not "can be taken". Pins and defended pieces make the difference.
- Asking the engine about every best move. That is about 20 searches a game instead of one in ten games.

## Try it

1. Change `BRILLIANT_GAP` to 5. How many more games get a mark in the demo? The saved rows are for the old rule, so what else must you do?
2. Remove the legal-move check in `isSacrifice`. Which test fails, and why?
3. Show the player's rating next to the total. Where would you read it?
