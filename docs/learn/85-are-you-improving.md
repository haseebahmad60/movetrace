# 85. Are you improving?

Decisions D-390 to D-392. Read notes 22 (trends) and 40 (the Progress page) first. The numbers behind this note are in docs/archive/progress-review.md.

## What it does

The Progress page answers three questions, in this order.

1. **Are you improving?** Your rating over the last games, and how far luck alone could move it.
2. **Are your moves getting better?** Accuracy, blunders, and then each part of your play: opening, endgame, time trouble, tactics.
3. **What did practice bring?** (Practice view) How many of your own mistakes you have learned.

The first one needs no analysis. It is there right after an import, also on the home page.

## The idea: how far does luck go?

Throw a coin 100 times and take a step to the right for heads, to the left for tails. You will not end where you started, and nobody would say that you got better at throwing coins. That is a random walk. A rating does the same when your strength stays the same.

There is one difference. If luck brings you above your real strength, the site expects you to win more. You don't, so you lose points again. It is like a coin on a rubber band. So the walk doesn't go on forever.

`usualSwing(games, step, draws)` puts this in a formula:

- `step` is how much one game can move the rating. About 16 on Chess.com, so 8 for a win against an equal opponent.
- `keep = 1 - PULL * step` is the rubber band: how much of the distance to your real strength is left after one game. For a step of 16 it is 0.977.
- `settled` is how far the rating strays in the long run.
- After n games the swing is `sqrt(2 * settled * (1 - keep ** n))`. For small n it grows like a random walk. For large n `keep ** n` is almost 0 and it stops growing.

The result is one standard deviation. The page calls two of them "what luck alone can do". That is the gray area in the chart.

## How it works, step by step

**The rating (`ratingReport` in packages/core/src/rating-trend.ts)**

1. Sort the games by time and leave out the unrated ones (`isUnrated`).
2. `stepsOf` works out the step of each game: the rating change divided by how surprising the result was. A win against a weaker player is no surprise and moves little.
3. `settlingGames` skips the start of a new account. There the steps are huge, because the site is still looking for your level.
4. The range starts at the rating before its first game.
5. `usualSwing` gets the middle step of these games, so it fits this player.
6. `z` is the change divided by the swing. From 2 on it is "Yes, you are getting better", from 1 on "Probably, yes", and in between "You are holding your level".
7. For a shorter range it calls itself once more with all games. That gives the sentence "Over all 819 games it went up 233 points".

**The words (`ratingText` in apps/web/src/progress/rating-text.ts)**

What happened comes first, and then if luck can do it. "No clear change" next to a drop that you can see sounds wrong.

**What changed (`playChanges` in packages/core/src/play-changes.ts)**

1. `windowFor` picks how many games to compare: 100 with 100, or two halves when there are fewer.
2. Each row says for one game what it counts, like "errors, and moves". The rows come from the Tutor.
3. `compareRatios` gives the difference and its standard error, measured between games.
4. `CHANGE_SE = 3`: only beyond three standard errors it is called better or worse.
5. `loadPlayChanges` in the worker does this for all time controls and all ranges at once. So a click on "50" shows its answer without waiting.

**The page (`ProgressPage.tsx`)**

The time control and the number of games are in the address: `#/progress?tc=rapid&last=50`. The page has no state of its own for them. So the back button, a bookmark and the other views all know them.

## Files to read, in this order

1. `packages/core/src/rating-trend.ts`: `usualSwing`, then `ratingReport`
2. `packages/core/test/rating-trend.test.ts`: the test names read like a list of rules
3. `packages/core/src/trends.ts`: `CHANGE_SE`, `windowFor`, `compare`
4. `packages/core/src/play-changes.ts` and its test
5. `apps/web/src/progress/rating.ts`: which games go in
6. `apps/web/src/progress/rating-text.ts` and `play-text.ts`
7. `apps/web/src/progress/ProgressPage.tsx`, then `RatingTrend.tsx`, `PlayTrend.tsx`, `TrendChart.tsx`, `Practice.tsx`
8. `e2e/progress.spec.ts`

## Behind the scenes

- **Why not accuracy?** In rapid, 100 rating points are worth half a point of accuracy, but one game swings by five points. The signal is there, but the noise is ten times as big. You would need about 930 games on each side.
- **How do you test a formula about luck?** With players who can't have changed much: over 20 games nobody gets much stronger. We cut the games of real players into 142,857 pieces of 20 games. The changes were spread 0.99 times as wide as the formula says.
- **How do you find false alarms?** Put the games in random order. Now the "last 100" and the "100 before" are the same mix, so nothing can have changed. Count how often the page still says "clearly". This is called a permutation test.
- **Why is the limit 3 and not 2?** With one comparison, 2 is fine: luck passes it 1 time in 20. The page makes about ten comparisons at once, so something would pass it all the time.
- **Why does the chart measure its own width?** An SVG that is scaled to the screen scales its text too. On a phone the text was 7 pixels high. Now the chart asks for the width (`ResizeObserver`) and draws with real pixels.
- **Why is the still part of the chart in `memo`?** The cursor moves with every pointer event. Without `memo`, React would draw up to 2,000 dots again each time.

## Common mistakes

- Reading "You are holding your level" as "you didn't get better". It means that luck can do as much. Over 100 games, a real gain of 50 points is invisible.
- Looking for the range where you look best. If you try five ranges, one of them looks good by luck.
- Mixing two accounts or two time controls. Each has its own rating. `oneRating` refuses two accounts.
- Coloring a number before you know that it is more than luck.
- Using `useState` for a choice that belongs in the address. It is gone after a reload.

## Try this

1. Set `CHANGE_SE` to 1 and open Progress. How many rows are suddenly "clearly" better or worse? Would you believe them?
2. Call `usualSwing(100, 40)` in a test. Why do new accounts swing so much more?
3. Remove the filter with `isUnrated` in `ratingReport`. Which test fails, and what would a player with many unrated games see?
4. Write a test with 200 made-up games in which the true strength rises by 100 points. How often does the page notice it?
