# 70. A fast home page

Decisions D-320 to D-324. Read notes 57 and 61 first.

## What it does

The home page shows its top part first and fills in the rest later. The page never freezes while it does that. If something never arrives, it offers a reload.

## What was slow

Measured with 2,300 real Lichess games, on a page slowed down three times:

|                               | Before                                  | After             |
| ----------------------------- | --------------------------------------- | ----------------- |
| The top of the page shows     | 3.0 s                                   | 0.6 s             |
| Longest freeze                | 3.7 s                                   | none over 0.15 s  |
| The advice on the first visit | 91 s                                    | in the background |
| The advice on the next visits | some seconds, after a "Finding..." text | with the page     |

There were three causes:

1. The page read every analysis before it showed anything. An analysis is the biggest thing in the database.
2. The advice needs the tactics in 500 games. Finding them took about 20 ms a game, all of it on the page.
3. Every visit did the big sums again, also when nothing had changed.

## How it works, step by step

1. `loadHomeStart` reads games, mistakes and the list of analyzed games. It does not open the analyses. The page shows.
2. The page asks a worker for `numbers`, `plan` and `week` (`heavy.ts`). The worker does them one after the other.
3. Meanwhile the page shows the plan of the last visit (`saved-plan.ts`). Since D-471 it also shows it after practice and imports, see note 94.
4. Each answer replaces its part of the page.
5. If the worker crashes or doesn't start in 10 seconds, the same code runs on the page.

## Files to read, in this order

1. `apps/web/src/home/OverviewPage.tsx`
2. `apps/web/src/progress/stats.ts`: `loadHomeStart`
3. `apps/web/src/data/heavy.ts`, then `heavy.worker.ts` and `heavy-jobs.ts`
4. `apps/web/src/home/saved-plan.ts`
5. `packages/core/src/tactics.ts`: `replay`
6. `apps/web/src/ui/Slow.tsx`

## Behind the scenes

- **Why does a worker help?** JavaScript on a page does one thing at a time. While it counts, no click is handled. A worker is a second thread.
- **What does a worker cost?** It can't see the page, and every answer is copied. So it sends back small results, not the games.
- **What if the data changes all the time?** During an analysis it does, every few seconds. Then the jobs rest, see note 106.
- **Why is the tactics code four times faster?** Six checks each played the same engine line again. Now it is played once and the result is kept as long as the line is in use.
- **Why name tactics during the analysis?** A game takes many seconds there. A few milliseconds more go unnoticed.

## Common mistakes

- Giving a worker's result a function. It can't be copied. A test in `scale.test.ts` checks every job.
- Trusting saved results. The plan is worked out again on every visit, so a wrong one is corrected.
- Waiting for an error. A request that never ends gives none, so you need a clock (`Slow.tsx`, `fromSite` in `sw.ts`).

## Try this

1. Open the developer tools, Performance, and record a reload of the home page. Find the worker's own row.
2. Make `newWorker` in `heavy.ts` throw an error. What still works, and what feels different?
3. Remove `games` from the list in `homeStamp`. When would the page show old advice, and for how long?
