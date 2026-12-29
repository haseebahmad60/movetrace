# 92. Finding bugs that the tests don't see

Decisions D-440 to D-443. The full list is in [weakness-review.md](../archive/weakness-review.md). Read notes 08 (puzzles), 06 (the Stockfish worker) and 54 (auto-next) first.

## What this is about

All tests passed, and the app still had about ten problems. Most of them sat between two features: puzzles and the engine, the deep scan and the site update, the import and the statistics. Each feature was tested alone.

## The late answer, step by step

1. You play a move. `onMove` asks the engine for the opponent's reply and waits with `await`.
2. You change the order. A new list of puzzles loads, and a new puzzle is on the board.
3. The engine answers. The old `onMove` goes on from its `await` and writes its position on the board.
4. Now the new puzzle shows the old position.

This is called a race condition. The fix is a number that goes up with every new puzzle:

```ts
const mine = turn.current; // before the await
const verdict = await judgeMove(step, uci);
if (turn.current !== mine) return; // another puzzle is on the board now
```

It must be a ref, not state. State inside `onMove` keeps the value it had when the function was made. A ref always gives the newest value.

`saved` uses the same number for the double click. The first click writes the turn into it at once. The second click sees that this turn is saved, and stops.

## The unfair comparison

The app compares your newer games with your older ones. If the older ones are rapid and the newer ones bullet, you look worse, but only the clock changed. `trendClass` in `packages/core/src/insights.ts` picks one time control, and both halves come from it.

Always ask what else changed between two groups before you believe a difference.

## Files to read, in this order

1. `apps/web/src/puzzles/PuzzlesPage.tsx`: `turn`, `saved`, `finish`, `onMove`
2. `packages/core/src/insights.ts`: `trendClass`, `weaknessTrend`
3. `apps/web/src/engine/deep.ts`: `deepScanDone`, and `startAnalysis` in `engine/run.ts`
4. `apps/web/src/update.ts`: when a new version may reload the page
5. `apps/web/src/games/game-filter.ts` and `games/GameFilters.tsx`
6. `e2e/one-answer.spec.ts`

## Behind the scenes

The filter lives in the address (`#/games?tc=rapid`). `gameFilterFrom` reads it and `gameFilterParams` writes it. So there is one source of truth, and a reload keeps your choice.

## Common mistakes

- Checking only before an `await`. The world can change during it, so check again after it.
- A test that can't fail. Our first test for the late answer passed on the old code as well: a pawn blocked the rook in the test position, so the late answer never came. Always run a new test against the old code once.
- Emptying a number box straight into a number. `Number('')` is 0, so the box jumps. Keep the text, and turn it into a number when you use it.

## Try it

- Remove `if (gone()) return;` after `nextStep` and run `pnpm e2e one-answer`. Which test fails?
- Let `weaknessTrend` use all games again and run the tests in `packages/core`.
