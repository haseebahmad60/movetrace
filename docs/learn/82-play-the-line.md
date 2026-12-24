# 82. Play the line yourself

Decisions D-380 and D-381. Read notes 26 (the game review) and the part about "Try a better move" (D-181) first.

## What it does

After a puzzle you can play the right moves on the board. You move, the other side answers, until the line ends. It also works for errors in the game review, on the Mistakes page, and after Lichess puzzles.

## How it works, step by step

1. A line is a start position and a list of steps (`WalkLine`). The engine found it earlier, so nothing is searched now.
2. You press "Play these moves yourself", or you just move a piece. `lineHere` finds the line that passes through the position on the board, and how far along it is.
3. `useLineWalk` keeps one number: how many moves of the line are on the board (`done`).
4. The right move adds 1. A wrong move is shown for half a second, then the piece goes back.
5. When it is the other side's turn, a timer adds 1 after 0.6 seconds. That is the answer you see.
6. `LinePanel` shows what to do and the moves so far.

## Files to read, in this order

1. `apps/web/src/line-walk.ts`: `fenAt`, then `lineHere`
2. `apps/web/src/components/useLineWalk.ts`
3. `apps/web/src/components/LinePanel.tsx`
4. `apps/web/src/pages/PuzzlesPage.tsx`: `follow`
5. `apps/web/src/pages/ReviewPage.tsx`: `follow`
6. `apps/web/test/line-walk.test.ts`

## Behind the scenes

- **Why show the wrong move at all?** chessground has already moved the piece. It only goes back when it gets a new position. Showing the wrong position first, then the old one, gives it that change.
- **Why is auto-next no problem?** Any click or key stops its countdown (D-221). Moving a piece is a click.
- **Why does the N key need a check?** N means "next puzzle". Typing "Nf3" in the move box would have skipped the puzzle.

## Common mistakes

- Comparing moves by name. "Nf3" can be two different knights. The code compares UCI ("g1f3").
- Keeping the board position in state next to `done`. Two copies can disagree. The position is always computed from `done`.

## Try this

1. Set `REPLY_MS` to 0. Why does it get harder to follow?
2. Change `yourSide` so you play the other side. What does the first move look like then?
3. In `lineHere`, leave out the move (`uci`). In the review, open an error, press "Show the answer" in "Learn from your mistakes", and move the piece of the game's bad move. What changes?
