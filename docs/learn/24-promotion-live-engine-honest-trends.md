# 24. Promotion picker, live engine and honest trends

Decisions D-048, D-049 and D-050.

## What it does

- **Promotion.** Moving a pawn to the last rank opens a small picker over the board: queen, knight, rook or bishop. Cancel puts the pawn back. A puzzle whose answer is a knight promotion is only solved by picking the knight.
- **Live engine.** Next to the mistake replay and the Deja vu board there is an eval bar, and below it the score ("+1.3", "#3"), the depth and Stockfish's best line written out ("12... Nc5 13. Nb5 Nxe4").
- **Trends.** The Progress page always says what changed ("81%, down from 89%") and then if luck can do that.

## How it works, step by step

1. **Promotion.** chessground calls our `after(from, to)` handler when a piece is dropped. `isPromotion` (in `promotion.ts`) checks for a pawn reaching rank 8 or 1. If so, `Board` stores `{ fen, from, to }` in state and draws the picker. A click sends `from + to + piece` ("e7e8n") to `onMove`. Cancel resets chessground to the old position and gives the turn back.
2. **Live engine.** `useLiveEval(fen)` in `engine/live.ts` asks one shared Stockfish worker to search the position to depth 18. `Engine.analyze` now takes an `onInfo` callback, called for every depth, so the bar moves while the engine thinks. When the position changes, `engine.stop()` sends UCI `stop`, Stockfish answers at once, and the newest position is searched next. Old answers are dropped because their FEN doesn't match.
3. **Eval bar.** `evalBarWhite` turns the score into White's share with the same win-chance curve used for mistakes, so small advantages are visible and big ones flatten out. A mate fills the bar.
4. **Best line.** `lineToSan` plays the UCI moves with chess.js and writes them like a score sheet.
5. **Trends.** `NowAndBefore` writes the two numbers and the direction. Then it says "Clearly better", "Clearly worse" or "Can be luck (±6.3)", from the test in `compare`. (Until D-391 this was `describeChange` in core.)

## Files to read, in this order

1. `apps/web/src/promotion.ts`, then the picker at the bottom of `apps/web/src/components/Board.tsx`
2. `packages/core/src/live-eval.ts` and its test
3. `apps/web/src/engine/engine.ts` (`analyze` with `onInfo`, `stop`)
4. `apps/web/src/engine/live.ts`, then `apps/web/src/components/EngineView.tsx`
5. `compare` in `packages/core/src/trends.ts`, then `NowAndBefore` in `apps/web/src/components/PlayTrend.tsx`
6. The promotion test in `e2e/pages.spec.ts`

## Behind the scenes

- chessground moves the piece on its own board before telling us. That is why Cancel has to set the position back, and also hand the turn back (chessground already gave it to the other side).
- Why one shared live worker? Each Stockfish worker takes memory and a CPU core. Only one board is looked at at a time, so one is enough.
- Why stop instead of waiting? A depth 18 search can take a few seconds. Without `stop`, fast stepping through moves would build a queue of searches nobody looks at.

## Common mistakes

- Sending "e7e8" for a promotion. chess.js needs the piece letter; without it the move is illegal.
- Showing a result for the wrong position. Always compare the answer's FEN with the FEN on screen.
- Hiding a real change because it isn't statistically clear. Show it, and say how sure it is.

## Try this

- Add MultiPV 3 and show the top three lines.
- Put the score at the player's end of the bar, like Lichess.
- Make the picker appear in a column on the promotion square.
