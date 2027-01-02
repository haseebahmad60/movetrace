# 54. No repeated puzzles, and auto-next

> Changed on Jan 2, 2027: the mix of new puzzles and repeats is a setting now, and off by default. See [note 141](141-new-puzzles-from-the-phone.md).

Decisions D-220, D-221 and D-626.

## What it does

1. A puzzle you missed, solved or skipped stays away for the day.
2. The same position from two games is one puzzle.
3. Most puzzles are new. Every third one is a review, and it has a "Review" badge.
4. After a solve, the next puzzle opens by itself.

## How it works, step by step

**The queue (`loadPuzzleQueue` in apps/web/src/puzzles/puzzle-queue.ts)**

1. `choose` takes the mistakes that fit the filter.
2. `onePerPosition` (core) groups them by `positionKey` and keeps one of each group. If you practiced one of them, it keeps that one, so its schedule counts for the whole group.
3. For a practice set, positions you tried in the last 24 hours are left out. If nothing else is left, they come back, so you can still practice.
4. The rest is split into new, due and extra. `mixReviewsAndNew` puts a due one in every third place.
5. Skipped puzzles go to the very end.

**A miss (`review` in packages/core/src/scheduler.ts)**

`dueAt` is now plus one day. Before, it was now plus 10 minutes, so the next visit started with it.

**Auto-next (`useAutoNext` in apps/web/src/puzzles/useAutoNext.ts)**

1. The page passes the id of the solved puzzle, or null.
2. While there is an id, a timer of 3 seconds runs.
3. A click, scroll or key stores that id in `stayOn`. The timer stops for this puzzle only.
4. When the time is up, it calls the page's newest `nextPuzzle`.

## Files to read, in order

1. `packages/core/src/scheduler.ts`: `review`, `puzzleStage`, `onePerPosition`.
2. `mixReviewsAndNew` in `packages/core/src/puzzles.ts`.
3. `apps/web/src/puzzles/skips.ts`.
4. `restingPuzzles`, `choose` and `loadPuzzleQueue` in `apps/web/src/puzzles/puzzle-queue.ts`.
5. `apps/web/src/puzzles/useAutoNext.ts`: `useAutoNext`, `useNextKey`.
6. `apps/web/test/puzzle-queue.test.ts`, then `e2e/feedback.spec.ts`.

## Behind the scenes

- The counts on the home page and in the menu use `onePerPosition` too. Otherwise the menu would say 12 and the page would have 10.
- Skips are in a small file of their own. The home page needs them, and importing `puzzles.ts` there would load the engine code too.
- The timer checks `document.hidden`. In a hidden tab, the next puzzle's clock would run while you are away.
- **The key that needed two presses (D-626).** N opens the next puzzle, and any key stops the timer. Both listened to the same press. The first listener stopped the timer, React drew the page at once, and its clean-up removed the second listener. The browser doesn't call a listener that is gone. So the first N only stopped the timer. `useNextKey` puts its listener up once per puzzle and keeps the newest function in a ref.

## Common mistakes

- **Counting in one way and listing in another.** Use the same function for both.
- **A timer with an old function.** The queue changes in the background. The timer has to call the newest function, so it is kept in a ref.
- **Removing repeats completely.** Reviews are how you learn. The problem was when they came, not that they came.

## Try this

1. Set `REVIEW_EVERY` to 1. What does the queue look like, and which test fails?
2. In `onePerPosition`, always keep the most expensive one. Which test fails, and what would the player see?
3. Remove the `latest` ref and call `next` directly. When does that go wrong?
