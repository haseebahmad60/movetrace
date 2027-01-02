# 08. Puzzles and spaced repetition

> Changed on Jan 2, 2027: the queue shows only new puzzles now, newest games first, and the ones you did are under "Repeats". See [note 141](141-new-puzzles-from-the-phone.md).

> Changed later: the rule for a right answer and the weak spots are now in [note 51](51-honest-numbers-and-recovery.md).

## What it does

Every mistake from your games becomes a puzzle: the position before your bad move, and the task "find the move you should have played". The app decides which puzzles to show and when to show them again, so the ones you keep getting wrong come back often and the ones you've learned go away.

## How it works, step by step

1. **Making puzzles.** `puzzleFromMistake()` copies the position, the engine's best move, the kind, the `weight` (how much win chance the real move lost, and since D-526 also how old the mistake is, learn note 104) and `bestWin` (your win chance with the best move).
2. **What's due.** `loadPuzzleQueue()` in `apps/web/src/puzzles/puzzle-queue.ts` takes every puzzle that has never been tried, plus every one whose review is due and not retired. Since D-220 every third puzzle is a due one, the others are new (learn note 54).
3. **Ordering.** Two choices:
   - `shuffledOrder()`: random, but heavier mistakes are more likely to come first, and two puzzles from the same game are never within 10 of each other. It builds the list one pick at a time: drop puzzles whose game was used in the last 10 picks, then pick at random with chance proportional to weight. A look-ahead step places games that still have many puzzles left first, so they can't pile up at the end.
   - `groupedByGame()`: all puzzles of a game together, in move order, worst game first. Good for reviewing one game like a lesson.
4. **Checking an answer.** `isCorrect()`: the engine's move is always right. Any other move is played on a copy of the board, the engine evaluates it (depth 12), and `keepsResult()` decides. It's correct if it keeps the same expected result (win, draw or loss) or better, and isn't itself a mistake.
5. **Recording.** `recordAttempt()` saves the attempt in `attempts` (kept forever), updates the review state with `review()`, and adds both to the sync queue. All in one Dexie transaction.
6. **Scheduling** (`packages/core/src/scheduler.ts`), a simplified SM-2, the algorithm behind Anki:
   - Solved: streak + 1. Next review in 1 day, then 3 days, then previous interval x `ease`. `ease` goes up by 0.1.
   - Failed: streak back to 0, back in 1 day, `ease` down by 0.2 (never below 1.3).
   - 4 solves in a row: retired.

## Files to read, in this order

1. `packages/core/src/puzzles.ts` and `test/puzzles.test.ts`
2. `packages/core/src/random.ts`: a seeded random generator, so shuffle tests are repeatable
3. `packages/core/src/scheduler.ts` and `test/scheduler.test.ts`
4. `apps/web/src/puzzles/puzzle-queue.ts` (which puzzles, from the database) and `apps/web/src/puzzles/puzzles.ts` (judging a move with the engine)
5. `apps/web/src/puzzles/PuzzlesPage.tsx` and `apps/web/src/board/Board.tsx`

## Behind the scenes

- **Why spaced repetition works:** memory fades on a curve. Reviewing just before you'd forget strengthens it more than reviewing often. Each success shows you remember longer, so the gap grows.
- **Why `ease` changes:** puzzles you find easy spread out faster; hard ones stay close.
- **Why a seeded RNG:** `Math.random` gives different results every run, so a test like "the gap is always above 10" could pass today and fail tomorrow. A seed makes every run identical.
- **Why log every attempt separately** from the review state: the review state only says "where are we now". The attempt log says what happened every time, which is what streaks, stats and the later gamification (XP, badges) need. You can't rebuild history you didn't save.
- **chessground** draws the board but knows no rules. `Board.tsx` asks chess.js for the legal moves of every piece and passes them as `dests`, so only legal moves can be played.

## Common mistakes

- Checking the answer by comparing SAN strings, or only accepting the one engine move.
- Mutating a review state object instead of returning a new one. `review()` always returns a new object, which makes it easy to test and safe to use in React state.
- Bringing a failed puzzle back after minutes. You then repeat a move you just read, and it feels like the app is stuck (D-220).

## Try this

1. Change `RETIRE_AFTER` to 3. Which tests fail?
2. In `shuffledOrder`, remove the look-ahead (`tight`) block and run the tests. Read the failing test and explain why the gap broke.
3. Add a third order, "worst first", that sorts by weight. Where would you add it in the UI?
