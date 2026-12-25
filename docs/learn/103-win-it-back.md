# 103. Win it back

Decision D-525. Read notes 15 (multi-move puzzles) and 99 (what your games add up to) first.

## What it does

You had a winning position and didn't win the game. "Win it back" puts you on the board again, shortly before the win got away. Stockfish plays the other side. Stay winning for 10 moves, or give mate, and the game is won back.

When a move lets the win slip, the app says so at once. The piece goes back, and you look for a better move. At the end you see what you played in the real game.

The home page offers one such game a day. When it is done, the usual advice comes back.

## Why we built it

We looked for what costs a player the most points. For that we took the games of two public players and compared:

| What                              | Points lost in 20 games |
| --------------------------------- | ----------------------- |
| Winning games that were not won   | 2.4 and 4.0             |
| The best advice the home page had | 0.06 and 0.13           |

The app already had puzzles from missed wins. But a puzzle ends after one or a few moves. To win a won game you have to play good moves until the end, against someone who fights back. That is a different skill, so it needs a different exercise.

## How it works, step by step

1. `slippedWin` (core) reads the scores of an analyzed game. It finds two plies: `slip`, your move that let the win go, and `from`, where the exercise starts. `from` is up to three of your moves earlier. If it always started at the mistake itself, you would know that this very move matters.
2. `loadSlippedGames` runs this for all games you didn't win. It runs in the worker, because it reads every analysis.
3. The page opens the next game: first one you haven't played yet, the newest first. When none is left, the ones that took a slip or a hint come again.
4. `firstTurn` lets Stockfish look at the start. Its answer is the hint, and the search loads the engine, so your first move is judged quickly.
5. You move. `holdWin` asks Stockfish about the position after it. If your win chance is still 70% or more, the move holds, and Stockfish's best answer is played on the board.
6. After 10 moves, or checkmate, `saveWonBack` saves the result.

## Files to read, in this order

1. `packages/core/src/conversion.ts` and `packages/core/test/conversion.test.ts`
2. `apps/web/src/slipped-wins.ts`: which games, in which order, and where results are saved
3. `apps/web/src/win-back.ts`: `holdWin`, the judge
4. `apps/web/src/components/win/useWinBack.ts`: one round, as a list of phases
5. `apps/web/src/components/win/WinBack.tsx` and `apps/web/src/pages/WinPage.tsx`: what you see
6. `apps/web/test/win-back.test.ts` and `e2e/win.spec.ts`

## Behind the scenes

- **Two limits, 80% and 70%.** You need 80% to count as winning, but only 70% to keep it. With one limit, a step from 81% to 79% would be "a win that slipped". Two limits with a gap stop this jumping back and forth. Engineers call that hysteresis. A thermostat does the same.
- **One search, three answers.** A search of the position after your move gives the score, Stockfish's reply and the move it expects from you next. So each turn needs one search and not three.
- **The engine's own move always holds.** Otherwise you could land in a position where no move passes.
- **The mistake from the game must not pass.** Two searches of the same position can differ a little. In 5 of 97 games the move that lost the win got more than 70% in the second look. For exactly that move the worse of the two scores counts.
- **Draws.** Stalemate and the third repetition are rules, not opinions, so chess.js decides them. It also checks the position after Stockfish's reply: if it can force a draw, your move gave the win away.
- **Why is `slipped-wins.ts` its own file?** The home page needs the list but not the engine. Together in one file, the home page would load the engine code for nothing.
- **What does it cost the home page?** Nothing we could measure. It opened in about 160 ms with and without the search for a game. It reads analyses in groups of ten and stops at the first hit.

## Common mistakes

- Starting the exercise exactly at the mistake. Then the position itself is a hint.
- Letting a late answer of the engine change the board. The player may have opened another game by then. `run.current` counts the questions, and an answer to an old question is dropped.
- Saying "you never win won games". Look at the opponents too. Theirs slipped about as often.

## Try this

1. Set `WIN_BACK_MOVES` to 3 and play a round. Too easy? What would 20 be like?
2. Set `LEAD_MOVES` to 0. Which tests fail? Play two games and notice how it feels to know that the first move matters.
3. In `holdWin`, remove the check after Stockfish's reply (`saved`). Which test fails, and what would the player see?
