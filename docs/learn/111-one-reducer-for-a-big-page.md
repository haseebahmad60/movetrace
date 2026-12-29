# 111. One reducer for a big page

Decisions D-553 and D-554. Read notes 08 (puzzles) and 36 (puzzle feedback) first.

## What was wrong

The Puzzles page had 26 calls of `useState`. Many of them belonged together. When a puzzle ended, the page had to reset the hint, the wrong moves, the last move, the line and ten more things. Each new feature added one, and it was easy to forget one.

## The idea

A reducer is a function: `(state, action) => new state`. The page doesn't change values. It says what happened, like `{ type: 'hinted' }`. The reducer decides what that means.

## Three parts

1. **`puzzle-state.ts`: the rules.** What the page knows (`PuzzleState`), what can happen (`PuzzleAction`), and what follows (`puzzleReducer`). No engine, no database, no clock.
2. **`usePuzzleRun.ts`: everything that takes time.** It loads the queue, asks Stockfish, waits, and saves. When an answer comes, it sends an action.
3. **`PuzzlesPage.tsx`: the look.** It reads the state and draws.

## One wrong move, step by step

1. You drop a piece. The page calls `onMove`.
2. The hook sends `moved`. The status is now `checking`.
3. It asks the engine with `judgeMove`.
4. The answer is "wrong". The hook sends `refused`.
5. The reducer counts it. The first time, the piece goes back and you may try again. The second time, the move stays, and the hook saves a failed try.
6. The hook sends `finished`, and the page shows the answer.

## Files to read, in this order

1. `apps/web/src/puzzles/puzzle-state.ts`
2. `apps/web/test/puzzle-state.test.ts`: whole puzzles, played in a few lines
3. `apps/web/src/puzzles/usePuzzleRun.ts`
4. `apps/web/src/puzzles/PuzzlesPage.tsx`
5. `apps/web/src/review/review-board.ts`: the same idea without a reducer. One function says what the board shows.

## Behind the scenes

- **Why is `onBoard` so useful?** It makes the part of the state that belongs to one puzzle. A new puzzle gets a new one. One test checks that nothing of the old puzzle is left.
- **Why does the hook still have refs?** An answer can come after you went on. The hook counts puzzles in `turn` and compares the number before it sends an action. The reducer can't do this, because it only sees actions and not when they were asked for.
- **Why must a reducer be pure?** React may call it twice for the same action. If it saved to the database, you would have two tries.

## The folders

`apps/web/src` is sorted by feature. Everything about puzzles is in `puzzles`: the page, its parts, the rules and the queue. Shared things are in `engine`, `board`, `data` and `ui`. If only one feature uses a file, it belongs in that feature's folder.

## Common mistakes

- Changing the old state: `state.line.push(uci)`. React compares objects, so it sees no change. Make a new one: `[...state.line, uci]`.
- Actions like `setWrong`. Then the page decides again. An action says what happened, not what to set.
- Putting everything in the reducer. Whether the last move was typed only matters to the text box, so it is still a `useState`.

## Try this

1. Give the player two extra chances. Which line changes, and which test fails?
2. Add an action `{ type: 'undone' }` that removes the hint. What should happen to `helped`?
