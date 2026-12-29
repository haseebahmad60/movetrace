# 59. Whose game, whose move, and which analysis

Decisions D-270 to D-273. Read notes 11, 32 and 58 first.

## What it does

Four things that looked fine and were wrong in rare cases:

- A game that starts with Black to move gives each mistake to the right player.
- "Mistakes under 10 seconds" means you had under 10 seconds when you started to think.
- You can import yourself and a friend you played. Both keep their own side of the game.
- An old analysis on another device can't undo a newer one.

## Two players, step by step

1. You import Ann. Her game is saved as `chesscom:7`.
2. You import Bob, who played that game too. `saveGames` sees that `chesscom:7` belongs to Ann, so Bob's side becomes `chesscom:7@bob`.
3. Was the game analyzed already? The engine scores positions, not players. So Bob gets a copy of the analysis and his mistakes at once.
4. Both sides are sent to the server under their own account. There, both are game 7.
5. A puzzle comes back as `chesscom:7:12`. Ply 12 is a White move. Ann was White, so it is hers. `localGameIds` does this step.

Browsers that used the older version may have a mix-up: Bob's game with Ann's mistakes. `settleOldGames` runs once after the start. It finds mistakes made by the wrong color, moves them to Ann's side with their reviews and attempts, and makes Ann's game again if it was lost.

## Two analyses, step by step

1. The laptop analyzed game 7 on Monday, the phone on Friday. The phone synced first.
2. The laptop sends Monday's mistakes. The server has Friday's, so it saves nothing.
3. Its answer says: "I have a newer one, here are its mistakes." The laptop replaces its own and notes this in `supersededAt`.
4. If you analyze again on the laptop, that is the newest and wins.

## Files to read, in this order

1. `packages/core/src/classify.ts`: `sideToMove`, `moverOf`
2. `packages/core/src/move-times.ts`: `clocksBefore`
3. `packages/core/src/chesscom.ts`: `otherViewId`, `plainId`, `otherView`
4. `apps/web/src/games/game-views.ts`: `saveGames`, then `settleViews`
5. `apps/api/src/routes/sync.ts`: the route `/api/sync/games`
6. `apps/web/src/account/sync.ts`: `takeNewer`, `applyMistakes`
7. `apps/web/test/game-views.test.ts`: each story above as a test

## Behind the scenes

- **Why not a database upgrade for the repair?** Dexie runs an upgrade before the database opens. If it fails, nothing opens. A repair that fails in the background just tries again next time.
- **Why does the server clamp the time?** A phone set to 2035 would otherwise own the game until 2035.
- **Why `archived=1`?** A tab that was open before the update runs old code. It would save a dropped mistake as a new one. It doesn't ask, so it doesn't get them.

## Common mistakes

- Using a key that is unique today ("one game, one row") without asking who else could own the same thing.
- Taking "even number means White" as a rule. It is only true for the normal starting position.
- Measuring something just after the event when the question is about just before it.
- "Last write wins" when the last one to arrive is not the last one made.

## Try this

1. In `saveGames`, always use `plainId`. Which tests fail?
2. In the sync route, remove the check for `before.analyzedAt`. Which story breaks?
3. Look at `#/clock` before and after changing `clocksBefore` to return its input. Which row changes most?
