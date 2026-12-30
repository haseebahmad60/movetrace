# 108. Puzzles with a clear answer

Decision D-550. Read notes 08 (puzzles and spaced repetition) and 26 (MultiPV) first if you can.

## What it does

Not every mistake makes a good puzzle. You may have hung a pawn in a position where ten other moves were fine. Then "find the best move" has ten answers, and solving it teaches nothing. Such a mistake stays in your lists, but it is not a puzzle any more.

## How it works, step by step

1. The analysis finds a serious mistake, as before.
2. `goodMovesFor` asks Stockfish for the four best moves in that position (MultiPV 4).
3. `countGoodMoves` turns the four scores into win chances. It counts the moves that lose less than 10 points against the best one.
4. The number is saved on the mistake as `goodMoves`.
5. `isClearPuzzle` says yes for one, two or three. For four it says no, because four means "four or more".
6. `onePerPosition` leaves the unclear ones out of the queue. The Mistakes page still shows them, with a line that says why they are no puzzle.

One exception: the Deja vu session (`asksForRepeated`). If you play the same bad move in ten games, it is worth training, even when many other moves are fine.

## Files to read, in this order

1. `packages/core/src/good-moves.ts` and its test
2. `apps/web/src/engine/good-moves.ts`: the question to the engine
3. `apps/web/src/engine/analyze.ts`: `mistakesOf`
4. `packages/core/src/scheduler.ts`: `onePerPosition`
5. `apps/web/src/puzzles/puzzle-queue.ts`: what happens when a filter has only unclear ones
6. `apps/web/src/engine/puzzle-check.ts`: mistakes from before this change

## Behind the scenes

- **Why 10 points?** `goodAnswer` accepts a move that loses less than 10. If the two rules were different, a puzzle could say "the only good move" and then accept another one.
- **Why four moves?** We measured 115 real mistakes with 8 moves. Looking at 4 gives the same yes or no in 96%, in less than half the time.
- **Old mistakes have no number.** `goodMoves` is `undefined` there, and that counts as clear. A background check fills them in. It uses one engine and waits while another engine works, so it never slows down an analysis. Since D-614 the number also goes to your account, so a second device needn't count again.
- **Saving while things change.** The check saves in groups of 20. It compares `bestUci` before it writes, because the game may have been analyzed again meanwhile.

## Common mistakes

- Deleting the unclear mistakes. They are real mistakes and belong in the stats.
- Reading 4 as "exactly four". The engine was only asked for four.
- Treating "not checked yet" as "not clear". All old puzzles would disappear until the check is done.

## Try this

1. Set `MAX_GOOD_MOVES` to 1 and run the core tests. Which fail? How many of the sample puzzles are left in the app?
2. In the browser's dev tools, open IndexedDB, `mistakes`, and look at `goodMoves`. Open one with 4 on the Mistakes page. Can you find four good moves yourself?
