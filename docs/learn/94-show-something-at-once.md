# 94. Show something at once, count later

Decisions D-470, D-471 and D-477. Read notes 08 (puzzles) and 70 (the fast home page) first.

## What it does

The puzzles, the home page and Deja vu open at once. Measured with 833 games, the old and the new version on the same data:

|                                           | Before            | After             |
| ----------------------------------------- | ----------------- | ----------------- |
| Puzzles from Home, until you can move     | 2.4 s             | 0.9 s             |
| The same on a processor four times slower | 7 s               | 1.1 s             |
| Home page complete after a solved puzzle  | 1.2 s             | 0.3 s             |
| Deja vu from Home                         | 1 s, 0.4 s frozen | 0.5 s, 0.1 frozen |

Half a second of the puzzle's 0.9 is the opponent's move being played.

## The idea

A page rarely needs everything before it can show something. Ask three questions:

1. What do I need for the first screen? Only that is loaded first.
2. What can wait until the player gets there? Build it then.
3. What must be counted, but not now? Give it to the worker, and use the last answer until the new one comes.

## How it works, step by step

**The puzzles (question 1 and 2)**

1. `loadPuzzleQueue` reads the mistakes and the reviews. It sorts them and returns up to 300 rows. A row has an id, a game, a weight, and a function `build`.
2. `PuzzlesPage` calls `build()` for the first row only. That reads the position with chess.js and makes the `Puzzle`.
3. While you solve it, `preparePuzzle` gets the next one ready.

Before, step 1 built all 300, and it read every game to find the repeated positions.

**The repeated positions (question 3)**

1. After the home page's advice, the worker runs `findRepeated` and saves the ids of the puzzles in the settings table.
2. The page reads that list with `lastRepeated` and gives it to the queue. It doesn't wait for a new one.

**The home page (question 3 again)**

1. `savedPlan` reads the advice of the last visit. It is still good after you solved a puzzle or imported games. The numbers in it are counted again, which is quick.
2. A finished drill makes it wrong, so then it is thrown away.
3. The worker works out the new advice. `useSteadyPlan` shows it if it comes in the first 4 seconds. Later than that, a different headline becomes a link.

**Deja vu**

1. `dejaVuForPage` asks the worker for the repeated positions.
2. The worker does one job after the other. This one goes in front, because you are looking at an empty page.

## Files to read, in this order

1. `apps/web/src/puzzle-queue.ts`: `QueuedPuzzle`, then `loadPuzzleQueue`
2. `apps/web/src/pages/PuzzlesPage.tsx`: search for `build()` and `preparePuzzle`
3. `apps/web/src/repeated.ts`
4. `apps/web/src/saved-plan.ts`: `savedPlan`
5. `apps/web/src/components/NextStep.tsx`: `useSteadyPlan`
6. `apps/web/src/dejavu-load.ts`, then `onmessage` in `heavy.worker.ts`

## Behind the scenes

- **Why is `build` a function?** A function costs nothing until you call it. This is called lazy building. The row keeps the result of the first call, so the same puzzle is always the same object. React compares objects, and a new one would restart the puzzle.
- **Why does the page keep its own copy of Deja vu?** The answer comes back as a message, and messages are copied. Asking again for the same data would copy it again.
- **Why 4 seconds?** By then you have read the headline and may be moving to the button. An older piece of advice is better than a button that changes under the mouse.

## Common mistakes

- **Measuring once, or on different data.** Our first numbers came from two test browsers, and one of them had saved less of its work. Some times of the old version looked twice as long as they are. Measure both versions on the same data with the same steps.
- **Showing old data without checking it.** `savedPlan` asks what could have changed. A drill you finished must not be the advice again.
- **A spinner as the fix.** It tells you to wait, but you still wait.

## Try this

1. In `loadPuzzleQueue`, call `build()` for every row before you return it. Open the puzzles with the Performance tab recording. How long is the longest task?
2. Set `SETTLE_MS` to 0. What do you see on the home page after an import?
3. In `heavy.worker.ts`, use `waiting.push` for every job. Open Deja vu a second after the home page. What changes?
