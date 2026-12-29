# 60. Draws by repetition

Decisions D-274 and D-275. Read note 56 first.

## What it does

If you are winning and repeat moves until the game is a draw, that is now a missed win. Before, the app could say that the last move was fine.

## Why it went wrong

The engine got one position at a time, as a FEN. A FEN has no memory. It doesn't say "we were here twice already". So the engine saw a queen more for you and answered "winning".

## How it works, step by step

1. `pliesFromPgn` gives all moves of the game.
2. `positionHistories` makes a start position and a list of moves for each position. It starts at the last capture or pawn move. Nothing from before that can ever come back.
3. The app sends `position fen <start> moves g1f3 g8f6 ...` instead of only `position fen <now>`. The engine now knows that one more repetition is a draw.
4. `drawAtEnd` looks at the last position. If it was there three times, the app writes 0.00 itself and doesn't ask the engine.
5. `findMistakes` sees the drop from winning to 0.00. It saves the rule in `drawnBy`, and `explainMistake` turns that into a sentence.

## Files to read, in this order

1. `packages/core/src/repetition.ts` (short)
2. `packages/core/test/repetition.test.ts`
3. `apps/web/src/engine/engine.ts`: `analyze`
4. `apps/web/src/engine/analyze.ts`: `analyzeGame`
5. `apps/web/src/progress/stats.ts`: `recheck` in `withScores`

## Behind the scenes

- **Why isn't step 3 enough?** The engine is asked "what is the best move here?". It assumes that the game goes on, even when it is over.
- **Why only the last position?** Chess.com ends the game at the third time. If a game went on after it, that site didn't count it as the end.
- **Which old games need a new analysis?** `gameKeys` already holds the key of every position. A game where two keys are equal is one to check. No engine and no replay needed.

## Common mistakes

- Comparing whole FENs. The move counters at the end always differ, so nothing ever repeats. `positionKey` cuts them off.
- Thinking that a stronger engine solves it. It would make the same error, because the information is missing.

## Try this

1. In `analyzeGame`, remove the `draw` part. Which test fails?
2. Make `positionHistories` always start at move 1. Do the tests still pass? What does it cost?
3. Set up a won position on the analysis board and repeat moves. Why does the score stay high there?
