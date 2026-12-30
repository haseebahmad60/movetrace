# 106. Quick with thousands of games

Decisions D-530 to D-533. Read notes 57 (one recommendation) and 70 (a fast home page) first.

## What it does

Movetrace stays usable with 4,881 games, also while new ones are being analyzed. No page stands still, and Deja vu opens during a long analysis.

## How we found it

All tests passed, and they use a few games. Then we imported all of Haseeb's games into a test browser and clicked through every page. We also let the browser list every long task: work that blocks the page for more than 50 milliseconds.

|                                                        | Before                               | After                            |
| ------------------------------------------------------ | ------------------------------------ | -------------------------------- |
| Deja vu, opened                                        | 5.4 s, one freeze of 1.5 s           | 4.1 s, longest stop 52 ms        |
| Deja vu, opened during an analysis                     | not there after 50 s                 | 7 s                              |
| Games page, 12 games analyzed with 2,000 there already | 27.7 s, frozen for 8.3 s of them     | 22.2 s, frozen for 0.5 s of them |
| Home page, 10 games analyzed with 2,000 there already  | 29 jobs asked, 25 waiting at the end | 4 jobs asked, none waiting       |

## How it works, step by step

1. **The big data stays where the work is.** The worker reads the games and keeps them. The Deja vu page sends it a question (which filters?) and gets the lists. Before, the page got all games: 37 MB, copied for every visit.
2. **Read only what is new.** Each analysis has the time when it was made, `analyzedAt`. An index on it gives all the times without opening one analysis. `withScores` compares them with the ones it knows and reads the rest. After one more analyzed game, that is one row and not 2,000.
3. **Rest after work.** `useReport` measures how long a report took. While games are analyzed, it waits ten times as long before it makes the report again. So a report never takes more than a tenth of the time, on any computer and with any number of games.
4. **Never cancel, never pile up.** A change during a report only marks it as `stale`. The running one finishes and shows, and one new run follows later.

## Files to read, in this order

1. `apps/web/src/data/report.ts`: `restTime`, then `useReport`
2. `apps/web/src/data/db.ts`: version 12, `analysisTimes`, `eachOf`
3. `apps/web/src/progress/stats.ts`: `withScores`
4. `apps/web/src/dejavu/dejavu-lists.ts`: `loadDejaVuLists`
5. `apps/web/src/data/heavy.ts`: `ask`, `hold`
6. `apps/web/src/dejavu/DejaVuPage.tsx`: the effect with `restTime`
7. `apps/web/test/report.test.ts` and `apps/web/test/list-stats.test.ts`

## Behind the scenes

- **Why did Deja vu never open?** The page waited for new data and then started again from the beginning. An analyzed game is new data. The next game was always ready before the lists were.
- **Why not a fixed pause?** Ten seconds are too long for a player with 50 games and too short for one with 5,000 on an old laptop. The report's own time fits both.
- **Why a compound index?** Tactic names count only when they come from the newest analysis and from today's rules. The index `[tactics.analyzedAt+tactics.rules]` holds both. Rows without tactics are not in it at all.
- **What happens to old data?** The browser builds the indexes at the first visit. No row changes, and there is a test for it.
- **The list that jumped (D-531).** A React component with another `key` is another component, with new scroll positions and closed boxes. The entry view had `key={spot.key}` around the list. Now it has none, and it forgets by itself what belongs to the last entry.
- **Work out what is on the screen, not what is in the list (D-628).** The Games page used to count the moves of all 4,887 games before it drew the first line. Now each line (`GameLine`) does that for itself. The page draws 40 lines, and the other 260 when it has time (`useDeferredValue`).
- **One request for each row is slow for many rows.** Reading the position keys of 1,900 games one by one took half a second. Reading the whole table takes 0.12. So from 200 rows on, `eachOf` walks through the table.

## Common mistakes

- Measuring with a small database. Everything is quick with 50 games.
- Moving all work into the worker. We tried it with the Clock page. The worker had to start first, and the page opened up to a second later. So its sums stayed on the page.
- Comparing an old and a new version in different browsers. The saved data differs, and so do the numbers. Copy the profile and open the copy with each version.
- Trusting the total time. An analysis that takes 28 seconds and one that takes 22 look alike. Frozen for 8 of them or for half of one does not.

## Try this

1. Set `REST` to 0 and analyze ten games with the home page open. Count the jobs in `heavy.ts` with a `console.log`.
2. Remove the index from version 12 and read all analyses in `analysisTimes`. Open the developer tools, Performance, and record the Games page during an analysis. What are the red marks?
3. Add `key={spot.key}` to `SpotView` again and open the 15th entry. Which browser test fails?
