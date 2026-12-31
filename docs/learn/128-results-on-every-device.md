# 128. Results on every device

Decision D-629. Read notes 118 (sync in pictures) and 122 (engine results on every device) first.

## What it does

You drill a position on the laptop and win a game back on the phone. After the next sync both devices know both. The same is true for the Lichess puzzles you tried, for your two puzzle ratings and for the daily goal.

Before, these stayed in the browser where you made them. A second device asked you to drill the same position again, and your rating there started from your game rating.

## The idea: a merge that can't go wrong

Two devices have different lists. Which one is right?

For attempts this is easy. They are a log, so the account keeps both. A drill is not a log. It is a state: "2 positions right, the last one at 18:05". Two states need a rule that makes one out of them.

Our rules have three properties, and they are the whole trick:

1. **The order doesn't matter.** Merging A into B gives the same as merging B into A.
2. **With three devices it doesn't matter which two come first.**
3. **Twice is like once.** Merging the same results again changes nothing.

So a device may send late, twice, or after another one. The end is always the same, and nobody has to find out who was first.

Taking the bigger number is the simplest rule of this kind. The bigger one of 3 and 7 is 7, in any order and as often as you like. Adding is not: 3 + 7 is 10, and after the same sync again it is 17.

Data with such rules has a name in textbooks: **CRDT**, conflict-free replicated data type.

## The rules

| Kind           | Field             | Rule                                                 |
| -------------- | ----------------- | ---------------------------------------------------- |
| Drill          | `clean`, `lastAt` | From the newer round                                 |
|                | `rounds`          | The bigger number                                    |
|                | `firstAt`         | The earlier time                                     |
|                | `doneAt`          | The later time, so a finished drill stays finished   |
| Game won back  | `clean`           | Yes, if it is yes on one of them                     |
|                | `at`              | The later time. But 0 ("it never was a win") stays 0 |
| Lichess puzzle | both              | The last try                                         |
| Rating         | all               | The rating with more puzzles behind it               |

An example. You finished a drill on the phone at 17:00. On the laptop, which doesn't know that, you miss a round at 18:00.

|              | Phone | Laptop | Together |
| ------------ | ----- | ------ | -------- |
| Clean in row | 3     | 0      | 0        |
| Rounds       | 3     | 4      | 4        |
| Last round   | 17:00 | 18:00  | 18:00    |
| Done at      | 17:00 | never  | 17:00    |

The newer state wins, so the count starts again. (Since D-640 a miss only sets the count to 0 when a finished drill is done again.) The drill still counts as done. It comes back only if you make the mistake in a new game.

## Step by step

1. You finish a drill round. `saveDrillRound` saves the new state, and in the same transaction a queue row with only this drill: `{ drills: { "white|...": state } }`.
2. Eight seconds later the sync starts. Games, attempts and reviews go first, as before.
3. `readChanges` asks the account what is new, now with `results=1` in the address. `takeResults` merges the answer into the lists here.
4. `sendResults` merges the waiting queue rows into one small package and sends it to `POST /api/sync/results`.
5. The server locks the player's row, reads the stored lists, merges, and writes a list only if it changed. A changed list gets the next revision.
6. The phone asks what came after the last revision it knows, and gets that list.

What you did before this update has no queue row. So the first sync sends all lists once, and the setting `resultsSent` remembers for which account.

## Files to read, in this order

1. `packages/core/src/results.ts`: the rules, about 100 lines
2. `packages/core/test/results.test.ts`: the last test tries the three properties with 2,000 random sets
3. `apps/web/src/dejavu/drills.ts`: `saveDrillRound`
4. `apps/web/src/account/results.ts`
5. `apps/web/src/account/sync.ts`: `runSync`, then `readChanges` and `applyChanges`
6. `apps/api/src/results.ts`, and the route `/api/sync/results` in `apps/api/src/routes/sync.ts`
7. `e2e/win.spec.ts`: the last test, with two browsers

## Behind the scenes

- **Why JSON in the table and not a row for each drill?** Nobody asks the database about one drill. The list is read and written as a whole, and it has a limit. Attempts are different: the reminder counts them with SQL, so each one has a row with real columns.
- **Why the lock?** Two devices send at the same moment. Without a lock both read the old list, both add their result, and the second one writes over the first. `nextRevision` locks the player's row, so the second one waits and then reads what the first one wrote. We tried 40 uploads at once in a real Postgres, and all 40 results were there.
- **What if a device's clock is wrong?** "Newer" comes from that clock. One that runs a day ahead would win for a whole day. So the server turns a time in the future into now.
- **Why does the rating take one side?** A rating is an estimate. Each puzzle moved it from where it was at that moment. Two of them can't be added up, and the middle of both would count the shared past twice. The one with more puzzles knows more about you.
- **The web app and the API don't go live at the same moment.** An older server sends no `results`. Then the app keeps its queue rows and waits. An older app doesn't ask for results, so a new server doesn't send what it wouldn't understand.
- **Why does the server merge, and the browser too?** The browser may have a drill that isn't sent yet. If it took the server's list as it is, that drill would be gone.

## Common mistakes

- **Adding up counters.** `a.rounds + b.rounds` sounds right. But the same drill comes back with every sync, and each time it would be counted again.
- **`Date.now()` inside a rule.** Then two devices get two different results from the same data.
- **Forgetting ties.** Two rounds in the same millisecond, or two ratings with the same number of puzzles: every device must pick the same one. That is why `mergeRatings` compares four more things.
- **Saving the state and the queue row one after the other.** If the tab closes in between, the other devices never hear of it.

## Try this

1. In `results.ts`, change `Math.max(a.rounds, b.rounds)` to `a.rounds + b.rounds` and run `pnpm --filter @movetrace/core test results`. Which tests fail, and which of the three properties is broken?
2. The laptop solved a Lichess puzzle at 10:00. The phone missed the same one at 11:00 and syncs first. What does each device show at the end? Then swap who syncs first.
3. Log in with a test account and finish a drill round. In the developer tools, delete the row `drills` (Application, IndexedDB, movetrace, settings) and press "Sync now". The drill doesn't come back. Why not? Now drill another position and press "Sync now" twice. Why is the first one there again?
