# 32. The clock report

Decision D-066. This note also had the card "Are old weaknesses coming back?" (D-067). Its place is now the table "Part by part", see note 85.

## What it does

- **Clock report** (`#/clock`, in the menu under Insights, and linked from Mistakes): how often you go wrong with under 10 seconds, 10 to 30, 30 to 60 and over 60 seconds on your clock when your turn began. Split by time control, with phase as counts. Each number links to those mistakes and puzzles.

## How it works, step by step

1. `loadClockReport` in `apps/web/src/reports.ts` reads the analyzed games and their mistakes.
2. `readClocks(pgn)` gives the clock after each ply, or `null` for a move without a clock comment (D-072, see learn note 34). `clockReport` in `packages/core/src/clock-report.ts` counts the player's own moves that have a reading in each range. That is the denominator.
3. `clocksBefore` turns "left after the move" into "there when the turn began" (D-271, note 59). Each mistake lands in the range of that value, from the same list. Rate = errors / moves × 100. A move without a reading is in neither count. A game whose readings can't be matched to its moves is left out completely.
4. Under 100 moves or 5 errors, the cell is marked "small sample".
5. Mistakes with no clock, and games with no clocks, are left out and counted on the page.

Why phase has no rate: only the mistake rows know their phase. To know the phase of every move we would have to replay every game.

## Common mistakes

- Dividing errors by errors ("40% of my blunders were under 10 seconds"). That says nothing until you know how many moves you made under 10 seconds.
- Reading cause into it. People run low on time in hard positions, and hard positions produce errors.
- Comparing bullet's under-10-seconds row with rapid's. They are different games.

## Files to read, in order

1. `packages/core/src/clock-report.ts`, `packages/core/test/clock-report.test.ts`
2. `packages/core/src/filters.ts` (the `clock` and `timeClass` fields)
3. `apps/web/src/reports.ts`, `apps/web/src/pages/ClockPage.tsx`

## Try this

- Change `MIN_CLOCK_MOVES` to 50. Which cells lose their "small sample" mark?
- Open `#/mistakes?clock=lt10&tc=blitz` and check the summary line.
