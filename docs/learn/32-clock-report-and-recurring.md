# 32. The clock report and "Are old weaknesses coming back?"

Decisions D-066 and D-067.

## What it does

- **Clock report** (`#/clock`, linked from Progress and Mistakes): how often you go wrong with under 10 seconds, 10 to 30, 30 to 60 and over 60 seconds on your clock when your turn began. Split by time control, with phase as counts. Each number links to those mistakes and puzzles.
- **Are old weaknesses coming back?** (on Progress): your last 20 analyzed games against the 20 before, per tactic, with how much you practiced that tactic before, and positions or structures where you went wrong again.

## How it works, step by step

**Clock report**

1. `loadClockReport` in `apps/web/src/reports.ts` reads the analyzed games and their mistakes.
2. `readClocks(pgn)` gives the clock after each ply, or `null` for a move without a clock comment (D-072, see learn note 34). `clockReport` in `packages/core/src/clock-report.ts` counts the player's own moves that have a reading in each range. That is the denominator.
3. `clocksBefore` turns "left after the move" into "there when the turn began" (D-271, note 59). Each mistake lands in the range of that value, from the same list. Rate = errors / moves × 100. A move without a reading is in neither count. A game whose readings can't be matched to its moves is left out completely.
4. Under 100 moves or 5 errors, the cell is marked "small sample".
5. Mistakes with no clock, and games with no clocks, are left out and counted on the page.

Why phase has no rate: only the mistake rows know their phase. To know the phase of every move we would have to replay every game.

**Recurring weaknesses**

1. `recurringWeaknesses` in `packages/core/src/recurring.ts` sorts games newest first. The first 20 are "recent", the next 20 "previous".
2. For each tactic: count per game in each window, times 10, then `compare` from `trends.ts`. The verdict is only "better" or "worse" when the change is bigger than twice its standard error with 10+ games on both sides.
3. Practice = puzzle attempts at mistakes with that tactic, made before the first recent game.
4. Spots: a position key with an error both before and in the recent window. A pawn structure needs two earlier errors, because structures are broad.

## Common mistakes

- Dividing errors by errors ("40% of my blunders were under 10 seconds"). That says nothing until you know how many moves you made under 10 seconds.
- Reading cause into it. People run low on time in hard positions, and hard positions produce errors.
- Comparing bullet's under-10-seconds row with rapid's. They are different games.

## Files to read, in order

1. `packages/core/src/clock-report.ts`, `packages/core/test/clock-report.test.ts`
2. `packages/core/src/recurring.ts`, `packages/core/test/recurring.test.ts`
3. `packages/core/src/filters.ts` (the `clock` and `timeClass` fields)
4. `apps/web/src/reports.ts`, `apps/web/src/pages/ClockPage.tsx`, `apps/web/src/components/Recurring.tsx`

## Try this

- Change `MIN_CLOCK_MOVES` to 50. Which cells lose their "small sample" mark?
- Open `#/mistakes?clock=lt10&tc=blitz` and check the summary line.
- Give `recurringWeaknesses` a window of 5 in a test. When does the verdict stop being "not enough games"?
