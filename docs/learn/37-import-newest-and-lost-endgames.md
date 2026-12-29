# 37. Import newest games, and deja vu without lost endgames

Decisions D-086, D-087 and D-400.

## What it does

1. "Import newest games" adds what you played since the last import: bullet, blitz, rapid and daily.
2. "Import all games" adds every game you have on Chess.com.
3. The Import page remembers your username.
4. Deja vu leaves out endgames you were already clearly losing.

## How it works, step by step

**1. Newest games (`importNewest` in apps/web/src/games/importer.ts)**

1. `stored` reads the account's games once. It collects the ids and the newest game per time control.
2. `importedUntil` on the account wins over those dates. It is written only when an import finishes.
3. The start date is the earliest of these, two days back, at the first day of its month.
4. `importAccount` asks for the months from there. Known ids are skipped, so reading a month again adds nothing twice.
5. It asks for every time control, not only the ones imported before (D-400). The old rule was a hidden setting: tick only rapid once, and blitz games never came.

**2. Why a date on the account, and not the newest stored game?**

Say you imported until October and come back in January. The import saves January first, then December fails. Now the newest stored game is from January. If that were the start, November and December would never be fetched. So the old date is saved before the first new game, and moves only at the end.

**3. One import at a time (apps/web/src/games/import-run.ts)**

The state is in the module, not in a component. `useSyncExternalStore` lets any page read it. If you leave the page, the import goes on and no second one can start.

**4. Lost endgames (`lostEndgamePlies` in packages/core/src/deja-vu.ts)**

1. `gamePhase` says if a position is an endgame.
2. With an analysis, the engine score becomes a chance of winning. Under 25% means lost.
3. Without one, the pieces are counted. Three points down means lost.
4. `findRepeated` skips those plies. The other positions of the same game still count.

## Files to read, in order

1. `apps/web/src/games/importer.ts`, then `apps/web/test/importer.test.ts`.
2. `apps/web/src/games/import-run.ts`, then `games/ImportNewest.tsx`.
3. `lostEndgamePlies` and `findRepeated` in `packages/core/src/deja-vu.ts`.
4. `markLostEndgames` in `apps/web/src/dejavu/dejavu.ts`: it reads analyses 200 at a time to save memory.
5. `e2e/import.spec.ts` for the whole flow.

## Common mistakes

- **Moving the mark too early.** Write "done until here" after the work, never before.
- **Trusting the other side's clock.** A game played before your last import can show up after it.
- **Filtering too much.** Losing positions in the opening stay, because repeating the same trap is worth seeing.

## Try this

1. In `importAccount`, remove the `if (!added)` line and run `importer.test.ts`. Which test fails?
2. Change `LOST_WIN_PERCENT` to 45 and look at the Deja vu page. What disappears?
3. In `importNewest`, use the exact date instead of the first of the month. Which test fails, and why?
