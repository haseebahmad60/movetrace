# 16. Gamification: XP, levels, streaks and achievements

## What it does

Rewards the habit of training on your own mistakes:

- **XP** for every puzzle: 10 for a mistake, 15 for a blunder, 20 for a missed win, plus 5 for each extra move of a line, doubled on your first try. A failed try still gives 1 XP.
- **Levels**: level 2 at 100 XP, level 3 at 300, level 4 at 600. Each level takes 100 XP more than the last.
- **Daily goal** (3, 5, 10 or 20 puzzles; 5 by default) and a **streak** of days in a row with the goal met.
- **13 achievements**, from "Solve your first puzzle" to "Meet your goal 30 days in a row".
- A **Progress page**, a chip in the header ("Level 3 · 4-day streak · 2/5 today"), and "+15 XP" after each puzzle.

## How it works, step by step

1. Nothing about XP is stored. When the header or the Progress page needs numbers, `loadProgress()` in `apps/web/src/progress/progress.ts` reads the attempts, the mistakes, the retired reviews, the number of analyzed games and the daily goal.
2. It hands them to `progressOf()` in `packages/core/src/gamification.ts`, which walks the attempts once, oldest first:
   - XP from `attemptXp(solved, info, firstTry)`. The first time a puzzle id appears is its first try.
   - A run counter for "solved in a row", reset on a miss.
   - Solved puzzles per local day, using `dayKey(ms, offsetMinutes)`.
   - The set of games you've solved puzzles from.
3. `streakOf(perDay, goal, today)` walks back from today. If today's goal isn't met yet, it starts from yesterday, so the streak doesn't look broken at breakfast.
4. `achievementsOf(stats)` checks each badge rule. A rule is one stat and one target, so a badge is one line in the `RULES` table.
5. The page uses `useLiveQuery(loadProgress)`. Dexie notices which tables the query read and runs it again when one of them changes. So saving an attempt updates the header by itself, with no events or global store.

## Files to read, in this order

1. `packages/core/src/gamification.ts`, top to bottom
2. `packages/core/test/gamification.test.ts`, especially the time zone and streak tests
3. `apps/web/src/progress/progress.ts`
4. `apps/web/src/progress/ProgressPage.tsx` and `apps/web/src/progress/ProgressChip.tsx`
5. `apps/api/src/routes/sync.ts`: attempts and `settings` in `/api/sync/state`, and `PUT /api/settings`
6. `apps/api/drizzle/0002_user_daily_goal.sql`

## Behind the scenes

- **Derived state.** XP is a function of the attempts log, like a bank balance is a function of the transactions. Storing only the log means there's one source of truth. If a rule changes (say, missed wins become worth 25), every old attempt is re-counted correctly. Decision D-029.
- **Time zones.** `getTimezoneOffset()` returns UTC minus local time in minutes: -300 in Pakistan. Subtracting it from a UTC timestamp and reading the UTC date gives the local date. Testing with a fixed offset makes the tests pass on any machine, including CI servers in UTC. One known gap: it uses today's offset for old attempts, which is slightly wrong around daylight saving changes. Pakistan has none.
- **Sync for free.** Attempts already synced for the plan's `puzzle_attempts` table. Phase G made `/api/sync/state` send them back, so a new device rebuilds the same XP and streak. Only the daily goal needed something new: a `daily_goal` column on `users`, migration 0002.
- **Duplicate attempts.** When pulling, an attempt is skipped if this browser already has one for the same puzzle at the same millisecond. The server has the same rule as a unique index.
- **What's left out on purpose:** leaderboards, coins and lives. They reward grinding over learning, and leaderboards need other people's data (decision D-030).

## Common mistakes

- Storing an XP counter next to the log. Sooner or later the two disagree.
- Using UTC days for streaks. A player in Lahore would see their streak break at 5 AM.
- Calling `Date.now()` during a React render. React may render twice; the lint rule `react-hooks/purity` catches this. The page reads today's date from the computed progress instead.

## Try this

1. Add an achievement "Solve 3 deja vu puzzles". What would you need to record that isn't recorded now, and would it still sync?
2. Change the level curve so each level takes 50% more XP than the last. Update `xpForLevel` and its test.
3. Set your computer's clock to 11:59 PM, solve a puzzle, wait two minutes, and solve another. Do they count on different days?
