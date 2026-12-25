# 55. The same mistake in nearly the same position

Decisions D-230 to D-232, with the rules of D-241 and D-242 from note 56. Read note 44 first.

## What it does

Two games are rarely equal after move 8. But you can still make the same mistake in both. Deja vu now finds these, shows each position, says why the move is wrong, and drills all of them.

## How it works, step by step

1. **Collect slips.** `slipsOf` takes every move of yours that lost 10 or more points of win chance.
2. **Group by move.** Only slips with the same color and the same move are compared. `readMove` names a move by its squares, because "Nd2" and "Nbd2" can be one move (D-242).
3. **Compare boards.** `boardSquares` writes a board as 64 letters. `squaresApart` counts the different ones. One moved piece is 2 squares. Up to 4 squares count as the same mistake, and up to 8 when the engine answers both the same way (D-241).
4. **Build groups.** `groupSlips` starts with the slip that has the most neighbors.
5. **Add the other games.** `nearest` looks for a position within 4 squares where the mistake was still possible. The engine then says if your usual move would have been wrong there too. Only then does the game count, with another move as played right (D-241). A game where the usual move was fine is left out (D-521).
6. **Make a spot.** `makeSpot` is the same function as for exact positions. It keeps the exact positions in `positions`, the costliest first.
7. **Replace.** An exact spot inside a group is dropped, so no slip counts twice.
8. **Show it in parts.** `spotGroup` decides which part of the list a spot belongs to.
9. **Explain.** The analysis already stores the engine's answer to your move. `whyWrong` in `SpotView.tsx` turns it into sentences.
10. **Drill.** `useDrill` goes to the next position after a clean round.

## Files to read, in this order

1. `packages/core/src/same-mistake.ts`
2. `findSpots`, `makeSpot` and `spotGroup` in `packages/core/src/spots.ts`
3. The D-230 tests in `packages/core/test/spots.test.ts`
4. `apps/web/src/components/dejavu/SpotView.tsx`, then `useDrill.ts`
5. `drillOf` in `apps/web/src/drills.ts`

## Behind the scenes

- **Why 4 squares, and 8 with the same answer?** We measured it. See note 56.
- **"The mistake was still possible":** after you play ...g6 the board is only 2 squares different. Without this check, the position after the mistake would count as a second chance.
- **Neutral visits:** your usual move can be fine in a nearby position. Then you did what you always do, so it doesn't move you towards "fixed".
- **Drill results:** a spot's key is its costliest position. New games can change which one that is, so `drillOf` looks under all of them.

## Common mistakes

- Testing only with made-up games. Ours repeated exactly, and real ones don't.
- Showing one better move for the whole group. It can be different in each position.

## Try this

1. Set `SAME_ANSWER_SQUARES` to 4. Which tests fail?
2. Remove the `touched` check in `nearest`. What happens to the "right" count?
3. Make a drill need one clean round for every position, up to 5. Which text has to change?
