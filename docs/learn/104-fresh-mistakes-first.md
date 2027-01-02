# 104. Fresh mistakes first

> Changed on Jan 2, 2027: the newest games come strictly first now, not only more likely. `freshness` is gone. See [note 141](141-new-puzzles-from-the-phone.md).

Decision D-526. Read notes 08 (puzzles) and 54 (the queue) first.

## What it does

New puzzles come mostly from your recent games. A mistake from 100 games ago counts half as much as the same mistake from today, one from 200 games ago a quarter.

## Why it changed

Before, only the cost of a mistake counted. That is fine with 30 games. With 500 games it isn't: most of them are old, so most puzzles are old too. For one player the first five puzzles of a day came from games that were 260 games ago (the median). Some of those mistakes the player doesn't make any more.

## How it works, step by step

1. `scopedGameIdsNewestFirst` gets the ids of your games in the order you played them. Only the ids: a list of 2,000 ids is small, but 2,000 games with all their moves are not.
2. `freshness` turns that into a number for each position: 1 for the last game, 0.5 after 100 games, 0.25 after 200. The formula is `0.5 ** (games / 100)`.
3. `loadPuzzleQueue` multiplies the cost of the mistake by that number. That is the weight of a new puzzle.
4. `sampleWeighted` picks at most 300 puzzles, and `shuffledOrder` puts them in order. In both, a heavier puzzle is more likely to come first.

## Files to read, in this order

1. `packages/core/src/puzzles.ts`: `freshness`, `sampleWeighted`, `weightedPick`
2. `apps/web/src/data/scope.ts`: `scopedGameIdsNewestFirst`
3. `apps/web/src/puzzles/puzzle-queue.ts`: `loadPuzzleQueue`
4. `apps/web/src/progress/stats.ts`: `nextPuzzle`, the puzzle on the home page
5. `apps/web/test/puzzle-queue.test.ts`: "starts with mistakes from recent games"

## Behind the scenes

- **Why games and not days?** If you stop for half a year, your last games are still your best source. With days, all of them would look old at once.
- **What if you made the same mistake again?** Then it is as fresh as the last time. The app keeps one puzzle for each position, and that may be the one from the older game. So `freshness` looks at all mistakes in that position and takes the newest.
- **Why don't reviews fade?** A puzzle you have tried has its own schedule: 1 day, 3 days, then longer. If old ones also became lighter, they would wait at the end of the queue and never be finished.
- **Why a logarithm in `sampleWeighted`?** The key was `random ^ (1 / weight)`. With a weight of 0.001 that is `random ^ 1000`, which is 0 for a computer, or close to it. Many puzzles would share the key 0, and their order would no longer be random. `log(random) / weight` has the same order and stays exact.

## Common mistakes

- A hard limit like "only the last 100 games". Game 101 then disappears although nothing about it changed.
- Reading all games to find out how old they are. The index on `playedAt` already knows the order.

## Try this

1. Set `FADE_GAMES` to 10 and open the puzzles a few times. What do you notice? And with 10,000?
2. Undo the logarithm in `sampleWeighted`. Run `puzzles.test.ts`. Which test fails, and what would a player notice?
