# 36. Puzzle feedback and reviews that come back

> Changed on Jan 2, 2027: puzzles you did are under "Repeats" now, and the queue shows the newest games first. See [note 141](141-new-puzzles-from-the-phone.md).

> Changed later: the rule for a right answer and the weak spots are now in [note 51](51-honest-numbers-and-recovery.md).
> The order of the queue changed again in [note 54](54-no-repeats-and-auto-next.md): new puzzles lead, and every third one is a review.

Decisions D-081 to D-085. The full analysis is in docs/archive/improvement-report.md.

## What it does

1. Puzzles you have to review are mixed into the new ones.
2. A wrong move gets a reason. A finished puzzle gets an explanation you can click through.
3. The move you played in the game is never accepted.
4. Extra practice doesn't retire a puzzle.
5. Weak spots compare opening, middlegame and endgame by errors per 100 moves.

## How it works, step by step

**1. The queue (`loadPuzzleQueue` in apps/web/src/puzzles/puzzle-queue.ts)**

1. `puzzleStage` gives each puzzle a stage: new, due, early or retired.
2. Due and new puzzles go into two lists. Each list is shuffled by `shuffledOrder`, as before.
3. `mixReviewsAndNew` fills the places one by one. Places 3, 6, 9 and so on are for a review, the others for a new puzzle.
4. For each place it takes the first puzzle whose game is not in the last 10. If the list whose turn it is has none, it looks in the other list.
5. Puzzles are built only after the list is cut to length, because building one reads the position with chess.js, which is slow.

**2. The reason (`judgeMove`, then `explainWrongMove`)**

1. The engine searches the position after your move. That was already needed to decide right or wrong.
2. The same answer holds the opponent's best line. Before this change we threw it away.
3. `explainWrongMove` in packages/core/src/explain.ts replays that line on a board and counts what is taken.
4. It never names the right move, since you may still have a second try.

**3. The explanation (apps/web/src/puzzles/PuzzleExplanation.tsx)**

1. It reads the mistake from IndexedDB. If the engine lines are missing, `ensureLines` asks Stockfish once and saves them.
2. A click on a move calls `onShow` with a position. The page keeps it in `shown`, and `boardFen` returns it instead of the puzzle's own position.

**4. The schedule (`review` in packages/core/src/scheduler.ts)**

A solve before `dueAt` returns the same object. `recordAttempt` compares `next === current` to see that nothing changed. Then it doesn't write or sync the review. Writing it would give it a newer time, and on another device it could replace a real review, because the newest one wins.

**5. The rate (`weakestPhase` in packages/core/src/insights.ts)**

Say you made 600 moves in the middlegame with 12 serious errors, and 100 in the endgame with 6. The count says middlegame. The rates are 2 and 6 per 100 moves, so the endgame is where you go wrong more easily. `countPhaseMoves` gets the 600 and 100 from the saved position keys.

## Files to read, in order

1. `packages/core/src/scheduler.ts`, then `scheduler.test.ts`.
2. `mixReviewsAndNew` in `packages/core/src/puzzles.ts`, then `loadPuzzleQueue`.
3. `judgeMove` in `apps/web/src/puzzles/puzzles.ts`, then `explainWrongMove`.
4. `PuzzleExplanation.tsx`, then `shown` in `PuzzlesPage.tsx`.
5. `weakestPhase` in `insights.ts`, and `loadPhaseMoves` in `apps/web/src/progress/stats.ts`.
6. `e2e/feedback.spec.ts` for the whole flow.

## Common mistakes

- **Testing each part and not the result.** The schedule had correct tests and the shuffle had correct tests. Together they hid the reviews. The new test asks the real question: do 9 due reviews show up in the first 27 puzzles?
- **Comparing counts when the groups differ in size.** Always ask "out of how many?".
- **Mixing two engine depths.** Depth 14 found the mistake, depth 12 judged the answer. Near the limit they can disagree.
- **A global Enter shortcut.** Enter goes to the next puzzle, but it also presses the focused button. The handler now ignores Enter on buttons and links.

## Try this

1. Set `REVIEW_EVERY` to 2 and run the core tests. Which one fails, and why?
2. In `judgeMove`, remove `!inGame &&` and run `apps/web/test/puzzles.test.ts`.
3. In `review`, remove the early return and solve one puzzle four times from its theme filter. Watch it retire.
4. Set `PHASE_RATIO` to 1 and see when a phase is named that hardly differs from the others.
