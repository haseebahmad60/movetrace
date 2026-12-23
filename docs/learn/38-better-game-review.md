# 38. A better game review

Decisions D-090 to D-095.

## What it does

1. The review opens with the story of the game in a few sentences.
2. Every move gets a comment about what it does.
3. "Learn from your mistakes" asks you to find the better move for each of your errors.
4. Engine lines play on the board when you click them.
5. You see opening names, accuracy per phase, and time per move.

## How it works, step by step

**1. From analysis to labels (`reviewGame` in packages/core/src/review.ts)**

1. The engine has already looked at every position (note 26).
2. `reviewGame` compares the win chance before and after each move and picks a label.
3. It looks up each position in the opening names. Moves up to the last known position become "Book", unless they are errors.
4. `phaseAccuracy` uses the same formula as the whole game, on the moves of one phase.

**2. The comment (`commentOnMove` in packages/core/src/review-comments.ts)**

1. An error goes to `explainMistake`, the same function the Mistakes page uses.
2. Any other move goes to `moveFacts`. It makes the move on a board and asks simple questions. Is a piece attacked now that wasn't before? Was the moved piece in danger?
3. Then it adds what the numbers show, for example that the second-best move was much worse.
4. The comment is made only for the move you look at, so opening a long game stays fast.

**3. Counting material (`lineBalance` in packages/core/src/balance.ts)**

Say you play Bxf6 and the pawn takes back. The old code started counting after Bxf6, so it saw only your lost bishop. The new code starts before it, sees a knight won and a bishop lost, and says nothing was lost.

It also looks at the end of the line. The engine's line stops after a fixed number of moves, sometimes right between a capture and the recapture. Those last captures are not counted.

**4. Learn from your mistakes (apps/web/src/components/review/useLearn.ts)**

1. The hook holds the question number, a status (find, checking, wrong, solved, shown) and the results.
2. Your move goes to `judgeMove` from the puzzles, with `goodAnswer` as the rule.
3. The engine needs a moment. If you skip meanwhile, `run.current` has changed and the late answer is dropped.

**5. What the board shows (`ReviewPage.tsx`)**

One `useMemo` called `board` decides it: a move of an engine line, the question, or the game position. Keeping that choice in one place stops the board, the arrows and the last move from disagreeing.

## Files to read, in order

1. `packages/core/src/balance.ts` and its test.
2. `packages/core/src/move-facts.ts` and its test.
3. `packages/core/src/review-comments.ts`, then `review-story.ts`.
4. `apps/web/src/components/review/useLearn.ts`, then `LearnPanel.tsx`.
5. `apps/web/src/pages/ReviewPage.tsx`.
6. `e2e/review.spec.ts` for the whole flow.

## Common mistakes

- **A correct function answering the wrong question.** `lineOutcome` was right about the line it was given. The line was missing its first move.
- **Testing the text and not its truth.** A test expected "9 points worse off" for a queen that had just taken a pawn. The right number is 8.
- **Reading only the errors.** The review looked fine on errors. Printing the comment of every move of four games showed the real problem in a minute.
- **Forgetting late answers.** An async result can arrive after the user has moved on.

## Try this

1. Change `WORTH_NAMING` in review-comments.ts to 1 and read a game. Is it better or just longer?
2. Remove the `settledLength` call in `lineBalance`. Which test fails, and why?
3. Add a fact to `moveFacts`: "doubles the rooks". Write the test first.
