# 140: Play both sides

Decision D-650. Read notes 49 (playing on from a mistake) and 82 (playing a line) first.

## What it does

In the game review you move a piece and the engine answers. With "Play both sides" on, the engine doesn't answer. You choose the opponent's move too, and the engine says how good it is.

## How it works, step by step

1. You play a move. `answerMove` judges it and finds the engine's best reply, as before.
2. The switch is a setting of the browser, `bothSides`. If it is off, the reply goes on the board after 0.6 seconds.
3. If it is on, the turn is marked `open`. The reply is known, but it stays off the board.
4. `otherSide` makes the opponent's turn out of what is known already. The best move there is the engine's reply. Their win chance is 100 minus yours.
5. Your move for the opponent is judged like any other. Then it is your turn again.

## Files to read, in this order

1. `apps/web/src/board/playout.ts`: `answerMove`, then `otherSide`
2. `apps/web/src/board/usePlayOut.ts`: how `step` is worked out, then `setBoth`
3. `apps/web/src/board/PlayPanel.tsx`
4. `apps/web/src/review/ReviewView.tsx`: `follow`, `leaveLine` and `playBoth`
5. Tests: `apps/web/test/playout.test.ts` and `e2e/review.spec.ts`

## Behind the scenes

- **No extra search.** The engine looked at the position after your move anyway, to judge it. That same answer says what the opponent's best move is.
- **The switch can change while the engine thinks.** So `move` reads it when the answer comes, not when the search starts.
- **"Your" means the player who moves.** The reasons are written for that player. For the opponent's move `aboutOpponent` turns "your pawn" into "their pawn".

## Common mistakes

- Judging the opponent's move with your win chance. A move that is good for them is bad for you, so every number has to be turned around.
- Asking "is the switch on?" to find out whose turn it is. The switch may have changed since. Each turn keeps its own answer (`open`).

## Try it

1. In `otherSide`, use `answer.win` instead of `100 - answer.win`. Which test fails?
2. Play a blunder for the opponent. Can you find the punishment before you read it?
3. Make the switch forget its value when you leave the review. What do you need instead of `setPref`?
