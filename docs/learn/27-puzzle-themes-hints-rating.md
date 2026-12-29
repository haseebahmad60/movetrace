# 27. Puzzle themes, longer puzzles, hints, one retry, and a puzzle rating

Haseeb asked for better puzzles: more themes, longer puzzles, a hint that shows which piece to move, a rating, and a second chance after a wrong move. Most ideas come from Lichess's puzzle trainer, which is open source. Decision D-055.

## What it does

- Every puzzle gets **themes**: mate in 1 to 4, the tactics (fork, pin, skewer and so on), sacrifice, quiet move, promotion, "starts with a check", "starts with a capture", how big the advantage is (crushing, advantage, hold the balance), the phase, and the length. A **Theme** menu on the Puzzles page lets you practice one theme. After each puzzle its themes show as buttons that open more puzzles like it.
- **Longer puzzles.** A forced mate runs all the way to the mate. A crushing position goes on for up to 5 moves, but stops as soon as you are 6 pawns ahead with no mate coming, because the rest is easy.
- **Hint**: rings the piece to move.
- **One retry**: the first wrong move puts the piece back with "Try again: one more chance". The second wrong move fails the puzzle and shows the solution with an arrow and its name ("The solution was Nf5").
- **Puzzle rating**: starts from your usual game rating (it started at 1500 before D-058, see note 29) with a question mark while it is provisional. It changes after each new puzzle and is shown at the top of the page.

## How it works, step by step

1. `puzzleThemes(m)` in `packages/core/src/puzzle-themes.ts` reads one mistake. It replays the engine's best line with chess.js to find mates (`mateLength`), plays the first move to see whether it checks, captures or promotes, and calls `isSacrifice` from the review code.
2. `estimatePuzzleRating` gives each puzzle a difficulty. Lichess rates a puzzle from thousands of players' tries. We have one player, so we estimate: start from your rating in that game, then add for length, quiet moves, sacrifices and subtle tactics, and subtract for mate in one and plain captures.
3. `puzzleFromMistake(m, gameRating)` now sets `themes`, `rating` and `moves` (from `maxPuzzleMoves`).
4. In the browser, `nextStep` in `apps/web/src/puzzles/puzzles.ts` plays the engine's reply and ends the puzzle early when the position is won enough (`WON_ENOUGH_CP`).
5. `PuzzlesPage.tsx` keeps `wrong` (wrong moves so far), `refused` (the last wrong move and what the engine has against it) and `hint` (the ringed square). The Board draws the hint as a chessground shape with only an `orig` square, which chessground draws as a circle.
6. `recordAttempt(puzzle, solved, seconds, usedHelp)` saves the attempt and:
   - schedules the puzzle as a miss when help was used, so it comes back soon;
   - on the **first** attempt only, updates the rating with `rate()` in `packages/core/src/rating.ts`. A clean solve scores 1, a solve with a hint or a retry 0.5, a fail 0 (`puzzleScore`).

## Glicko-2 in short

Each player has three numbers: the rating, the **rating deviation** (RD: how unsure we are) and the **volatility** (how jumpy the rating is). A new player has RD 350, so the first puzzles move the rating a lot. Every result shrinks RD, so later puzzles move it less. The expected score against a puzzle comes from the rating gap, and the change is (actual score minus expected score) times a factor that grows with RD. The volatility step is the one hard part; the code follows Glickman's paper line by line.

Why the start changed (D-058): the first version started everyone at 1500, like Lichess. But our puzzle difficulties are on the player's own game-rating scale, so a 600-rated player started 900 points above their puzzles. Now the start is the median of your last 50 game ratings, with RD 250. Learn note 29 has the details.

Why only first attempts count: after you have seen the answer, a repeat solve says little about your strength. Lichess does the same.

## Files to read, in order

1. `packages/core/src/puzzle-themes.ts`: themes, `mateLength`, `maxPuzzleMoves`, `estimatePuzzleRating`.
2. `packages/core/src/rating.ts`: `rate`, `expectedScore`, `puzzleScore`.
3. `packages/core/src/filters.ts`: the new `theme` filter (in links as `?theme=mateIn2`).
4. `apps/web/src/puzzles/puzzles.ts`: `nextStep`, `recordAttempt`, `loadPuzzleRating`. Then `themeCounts` in `apps/web/src/puzzles/puzzle-queue.ts`.
5. `apps/web/src/puzzles/PuzzlesPage.tsx`: the hint, the retry and the rating chip.
6. Tests: `packages/core/test/puzzle-themes.test.ts`, `packages/core/test/rating.test.ts`, and the promotion test in `e2e/pages.spec.ts` (wrong move, try again, hint, solve).

## Common mistakes

- Counting a mate from the wrong side. The best line alternates players, so a mate after half-move index `i` is the player's mate only when `i` is even.
- Giving a full point for a hinted solve. The rating would only go up for anyone who presses Hint every time.
- Rating repeats of the same puzzle. You would gain rating by memorizing answers.

## Try this

- Change `WON_ENOUGH_CP` to 300 and see puzzles end sooner.
- Make a hinted solve score 0, like Lichess, and watch how the rating moves.
- Add a theme "Underpromotion" (a promotion to anything but a queen) to `puzzleThemes`, with a test.
