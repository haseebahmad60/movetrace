# 31. Tactics that need proof, and engines that recover

Decisions D-064 and D-065.

## What it does

- "Fork", "hanging piece" and "back rank" are only named when the engine's line shows the tactic working.
- Explanations show engine facts first, then a separate "Pattern" part that is our reading of the line.
- A game review survives a crashed or frozen Stockfish worker.

## How it works, step by step

**Tactics**

1. `detectMotifs` in `packages/core/src/motifs.ts` now passes the engine line to each check.
2. `isFork(fen, uci, mover, line)` finds a move that attacks two valuable pieces, then needs one of them to be captured later in the line (from the second ply on), and `works(line)` to confirm the material really stays won.
3. `isHangingPiece` without a line only flags an undefended piece. With a line, the piece must be taken and the gain must hold.
4. `isBackRank` needs a line that ends in mate on the back rank, given by a rook or queen, with the king boxed in by its own pieces.
5. `explain.ts` returns `sentences` (facts from the board and the engine) and `patterns` (tactic names). `MistakeDetail` shows them under different headings.

**Recovery**

1. `apps/web/src/engine/review.ts` gives each position up to 2 tries.
2. A recoverable `EngineError` (crash or timeout) terminates that engine and starts a fresh one.
3. Finished positions are stored in `unfinished`, so a second review of the same game starts where the first stopped.
4. Cancel terminates every engine at once.

## Common mistakes

- Calling every double attack a fork. If both pieces are defended, nothing is won.
- Testing tactics with illegal positions. `tactics-precision.test.ts` checks every line is legal with chess.js before using it, and that caught several bad test positions.
- Retrying forever. A position that crashes Stockfish twice is reported, not retried a third time.

## Files to read, in order

1. `packages/core/src/tactics.ts` (`works`, `capturedLater`)
2. `packages/core/src/motifs.ts`
3. `packages/core/test/tactics-precision.test.ts`
4. `packages/core/src/explain.ts`, `apps/web/src/components/MistakeDetail.tsx`
5. `apps/web/src/engine/review.ts`, `apps/web/test/review.test.ts`

## Try this

- Add a position to `tactics-precision.test.ts` where a knight forks two defended rooks and the line wins nothing. It should not be called a fork.
- In the review test, make the fake engine crash on every position. What does the page say?
