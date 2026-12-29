# 99. What your games add up to

Decision D-510. Read notes 91 (a review counts as analysis) and 92 (the filters) first.

## What it does

Above the list on the Games page stand four numbers: your score, your accuracy next to your opponents', blunders per game, and wins that slipped. They follow the filters. Choose "Blitz" and "With Black", and they are about your blitz games with Black.

Each game now shows your color, the opponent's rating, both accuracies and your mistakes. A game that you were winning and didn't win says "was winning". Click it, and the review opens at the move where the win got away.

## Why it changed

The page had a small bar and one average. The average had no comparison: is 82% good? Next to your opponents' 79% you can tell. The number of mistakes in each game was already worked out, but nobody showed it.

## How it works, step by step

1. `listGames` reads the games. `withScores` adds what the analyses say, and makes one `GameRow` for each game.
2. For an analyzed game, `gameAccuracy` runs twice: for you and for your opponent. The engine scored every position, so no new analysis is needed.
3. `slippedWin` finds the move that let the win get away. It looks for the last time you stepped from a winning position (win chance of 80% or more) to one below that. Often that step is small, and the real mistake comes a move or two later. So it goes on to the first move of yours after which the win chance is under 70% (D-525).
4. The page keeps the rows that match the filters. `listStats` adds up exactly those rows.
5. `GamesSummary` shows the numbers. The home page uses `listStats` too, so both pages can't disagree.

## Files to read, in this order

1. `packages/core/src/conversion.ts`: `reachedWinning`, `slippedWin`
2. `apps/web/src/progress/stats.ts`: `GameRow`, `listGames`, `withScores`, `listStats`
3. `apps/web/src/games/game-filter.ts`: `matchesGame`
4. `apps/web/src/games/GamesSummary.tsx` and `apps/web/src/games/GamesPage.tsx`
5. `apps/web/test/list-stats.test.ts` and the last test in `e2e/one-answer.spec.ts`

## Behind the scenes

- **Two kinds of counts.** The score counts every game. The other three need the engine, so they count analyzed games only. The page says how many.
- **Why is the score gone when I filter by "Lost"?** It would always be 0%. The filter decides that number, not your play.
- **A game lost on time while winning.** No move gave the win away, so `slippedWin` gives the last move from a winning position.
- **The cost.** Each analysis is read once and its numbers are kept, so the list also stays quick with 2,000 analyzed games. See note 106.

## Common mistakes

- Averaging over all games instead of the analyzed ones. A game without an analysis has no accuracy. It doesn't have 0%.
- Counting blunders for the home page in one function and for the list in another. Sooner or later they differ.

## Try this

1. Change `CONVERSION_WINNING` from 80 to 95. What happens to "Wins that slipped"? Which other pages change?
2. In `slippedWin`, use `find` instead of `findLast` for the step over the line. Which test fails, and which move would you see?
