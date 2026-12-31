# 26. Review rebuilt: analyze first, brilliant and great moves, analysis board

Decision D-052. Builds on note 25.

> Steps 1 to 3 changed with D-551: the review uses the saved analysis and asks for the second-best move only where a label needs it (note 109).
> Since D-645 a sacrifice counts only when the opponent may legally take the piece (note 136).

## What changed and why

The first review asked Stockfish about each position while you stepped through it, so it waited after every move, and the board was small. Chess.com's Game Review works the other way: it analyzes the whole game first, shows a progress bar, then opens a finished report. Movetrace now does the same.

## How it works, step by step

1. `useGameReview(gameId)` (`apps/web/src/engine/review.ts`) looks for a saved review analysis in the `gameReviews` table. If there is one, the review opens at once.
2. If not (a finished scan also counts as the game's analysis, see note 91), `analyzeForReview` starts one Stockfish worker per allowed core, each set to `MultiPV 2`. They take positions from a shared counter (`next++`), so faster workers do more. Each answer has the best move, its line, and the second-best move with its eval. Progress is reported after every position.
3. The result is saved, and `reviewGame` labels the moves.
4. **Great:** the move played was the best, and the second-best move is at least 20 points of win chance worse. So it was the only good move.
5. **Brilliant:** the best move, also a piece sacrifice (`isSacrifice` checks that a knight, bishop, rook or queen can be taken by something cheaper, or is undefended), at least 10 points better than the second-best move, and the player is not worse after it. Recaptures never count.
6. The page shows the summary first. "Start the review" opens the move view: large board, eval bar from the saved evals, coach panel.
7. The **analysis board** (`AnalysisPage.tsx`) is a separate page. `onMove` on the board adds your move to `extra`; the position is the game position plus your moves. The live engine follows.

## Files to read, in this order

1. `packages/core/src/uci.ts` (`parseInfoAnyLine`, the MultiPV rank)
2. `apps/web/src/engine/engine.ts` (`multiPv` option, `second` in the result)
3. `apps/web/src/engine/review.ts` and `apps/web/test/review.test.ts`
4. `packages/core/src/review.ts` (`labelMove`, `isSacrifice`) and its test
5. `apps/web/src/review/ReviewPage.tsx`, then `apps/web/src/review/AnalysisPage.tsx`

## Behind the scenes

- MultiPV 2 makes Stockfish search two lines, about twice the work. That is why only the review uses it; analyzing all your games stays as fast as before.
- The board size is a fixed length worked out from the window (`calc(100vh - 11rem)` and friends), not a percentage. A percentage inside a grid column that sizes itself by its content has nothing to measure against, and the board shrank.

## Common mistakes

- Calling a move "great" because it is much better than the second-best when it is just taking back a piece. Every other move would lose a piece, but nobody finds a recapture hard.
- Reading the second line's score from the wrong side. UCI gives scores from the side to move; `toWhiteView` turns them into White's view before they are stored.

## Try this

- Show a "Book" label for the first moves that match the game's opening.
- Let the player pick a deeper review (depth 18) in Settings and save it with the depth.
- Add a "Retry" button on a mistake that lets you play the better move on the board.
