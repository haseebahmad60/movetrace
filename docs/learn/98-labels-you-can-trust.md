# 98. Labels you can trust

Decisions D-500 to D-502. Read notes 05 (the classifier) and 49 (explanations) first.

## What this is about

Movetrace gives a mistake a name, like "Hanging piece" or "Fork". The names matter. They decide which weak spot you see on the home page and which puzzles you get. A wrong name sends you to the wrong training.

We took games of two strong public players, 439 mistakes, and read the names one by one. 23 of the 74 "Hanging piece" labels were wrong, and 17 mistakes were missed free pieces, which had no name of their own.

## The wrong label, step by step

1. Your rook takes a rook on c2.
2. The opponent takes your rook back.
3. The old code looked only at step 2: "a rook was lost, nothing came back". So: hanging piece.
4. The new code also looks at step 1. You lost 5 and won 5. That is a trade.

In the code this is one number, `paid`: what the move itself took. The reply must win at least 2 pawns after `paid` is subtracted.

## The missing label, step by step

"Missed free piece" needs three facts (`isFreePiece` in `motifs.ts`):

1. The engine's best move takes a piece, and at the end of its line that piece is still won. `heldGains` works this out.
2. It isn't just taking back. If the opponent took your knight on d5 a move ago, taking on d5 is no gift. So we look at the move before.
3. Your own move didn't win as much somewhere else.

If one fact is unknown, there is no label. No name is better than a wrong one.

## Files to read, in this order

1. `packages/core/src/tactics.ts`: `moveGain`, `heldGains`
2. `packages/core/src/motifs.ts`: `isHangingPiece`, `fairMotifs`, `isFreePiece`, `renewMotifs`
3. `packages/core/src/mistakes.ts`: `renewMistakeMotifs`
4. `apps/web/src/data/db.ts`: `db.version(10)`
5. `packages/core/src/explain.ts`: `describeSacrifice`
6. `packages/core/test/tactics-precision.test.ts`

## Behind the scenes

Labels are saved with each mistake, so new rules don't change old mistakes by themselves. The upgrade to version 10 goes through all of them once. It doesn't need the engine, because the engine's lines are saved as well. A game whose labels changed goes into the sync queue, so your account gets them too.

The upgrade must never fail, or the app wouldn't open. So each mistake has its own `try`, and one that can't be read keeps its labels.

An old backup file can bring old labels back. `backup.ts` runs the same function on every mistake it reads.

## Common mistakes

- Looking at one move alone. In chess a capture only means something together with the moves around it.
- Fixing the rule for new data and forgetting the saved data.
- Making a rule stricter for everything at once. When we subtracted the trade for forks too, a real fork lost its name.

## Try it yourself

- Change `FREE_GAIN` from 2 to 1 in `motifs.ts` and run `pnpm --filter @movetrace/core test`. Do any tests notice?
- Take away the line with `takenJustNow`. Which test fails, and why?
- Set up a position where a rook takes a knight that a pawn defends. Does it get the new label? Work out the numbers before you run it.
