# 50. Puzzles that play the whole line, and a clear "well done"

Decisions D-170 and D-171.

## What it does

1. A puzzle lasts as long as its idea. A fork is two moves: the fork, then taking the piece.
2. The opponent answers from the engine's line, so you play the idea the puzzle was built on.
3. When you solve it, the board celebrates and a card says what you did well.

## How it works, step by step

**1. The length (`ideaLength` in packages/core/src/puzzle-themes.ts)**

1. `heldGains` plays the stored line. After each opponent reply it writes down how much material you are up compared with the start.
2. Then it walks backwards and keeps the smallest value from there to the end. So a knight you win now and lose two moves later counts as nothing.
3. `ideaLength` takes the last move where that number grows by 2 or more points.

Example: Nc7+ (a fork), Kd7, Nxa8. The gains are `[0, 5]`. The jump is at move 2, so the puzzle has 2 moves.

**2. Playing the line (`nextStep` in apps/web/src/puzzles/puzzles.ts)**

1. Each `LineStep` carries `line`, what is left of the stored line.
2. If you played its first move, the reply is its second move. No engine search is needed for that.
3. The engine still scores the new position, because your next move is judged against it.
4. If you played another good move, the line is dropped and Stockfish answers.

**3. A missing line (`preparePuzzle` in apps/web/src/puzzles/explain.ts)**

Mistakes from before December 2026 can have no engine line. Then the page finds the line first and saves it. It prepares the next puzzle while you solve this one.

**4. The success moment**

`praiseFor` in packages/core/src/praise.ts writes the text. `Solved` in PuzzlesPage.tsx shows it. `celebrate` on `Board` draws the check mark, and board.css animates it.

## Files to read, in order

1. `heldGains`, `ideaLength` and `maxPuzzleMoves`, then their tests in `puzzle-themes.test.ts`.
2. `nextStep`, then "plays the stored line to its end" in `apps/web/test/puzzles.test.ts`.
3. `praise.ts` and `praise.test.ts`.
4. `onMove` in `PuzzlesPage.tsx`.

## Common mistakes

- **Counting material right after a capture.** The other side may take back. Count after the reply, and check it stays.
- **Using "is it won?" to decide "is it finished?".** After a fork the position is already won, but the rook is still on the board.
- **Praise that isn't true.** After a move off the engine's line we don't know what comes next, so the card names the move and claims no win.

## Try this

1. Remove the backwards loop in `heldGains`. Which test fails, and why?
2. In `nextStep`, use `continueLine` on the stored line too. Which old bug comes back?
3. Turn on "reduce motion" in your system settings and solve a puzzle.
