# 119. The best move in a review

Decision D-555. Read notes 38 (the game review) and 82 (playing a line) first.

## What it does

In the game review, "Best move" puts the engine's move on the board instead of the one that was played. A second press goes back. It works on every move that wasn't the engine's first choice, so on a blunder and also on a good or excellent move. A green arrow points to the same move.

The button is off when there is nothing better to show: the move was the best, it was the only legal one, or it is a known opening move.

## How it works, step by step

1. The analysis has saved a line for every position: the engine's best move and what follows. So nothing new is calculated.
2. `reviewGame` gives each move two of them. `bestLine` starts before the move, `replyLine` starts after it.
3. `betterMove` answers one question: is there a better move to show? The button and the green arrow both ask it, so they can't disagree.
4. A press sets `shown` to `{ line: 'best', index: 0 }`. The review already had this state for the engine lines you can click. So the arrow keys, Escape and the eval bar worked at once.
5. `reviewBoard` sees that a line is shown and returns its position. With `isBest` it adds the star.
6. `BestStatus` says what the move would have kept: "It keeps your winning chance at 79%, not 19%."
7. Any step button calls `go`, which clears `shown`. So you go on in the game, not in the line.

## Files to read, in order

1. `packages/core/src/review-comments.ts`: `betterMove` and `commentOnBest`
2. `apps/web/src/review/review-board.ts`
3. `apps/web/src/review/ReviewView.tsx`: search for `showsBest`
4. `apps/web/src/review/MoveNote.tsx`: `BestStatus` and `moveArrows`
5. `packages/core/test/review-comments.test.ts` and `apps/web/test/review-board.test.ts`

## Behind the scenes

- **Which score belongs to the best move?** The score of the position before the move. An engine's score already assumes that the best move is played next.
- **Why can "excellent" and "best" have the same percent?** Two moves can be equally good. The engine still has to put one first. Then the text says "was about as good".
- **Whose view is a mate score?** Scores are saved from White's side. `mate: -3` means Black mates in 3. `forColor` turns it around for the player who moved.

## Common mistakes

- **A second state for the same thing.** A new `bestShown` flag next to `shown` would allow both to be on. Then the board and the text could say different things.
- **Reading the arrow on the wrong position.** The green arrow belongs to the position before the move, but the board shows the one after it. That is why the arrow alone was hard to read, and why there is a button.

## Try this

1. Let `betterMove` also answer for book moves. Which test fails? Look at a few openings: does the button help there?
2. Add the key "B" for the button in `onKey`. What should happen while you play a line yourself?
