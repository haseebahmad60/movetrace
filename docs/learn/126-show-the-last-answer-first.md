# 126. Show the last answer first

Decisions D-620, D-621 and D-622. Read notes 61 (open without internet), 70 (a fast home page) and 106 (thousands of games) first.

## What it does

You open the app and see your Deja vu list at once, also with 5,000 games. It is the list from your last visit. Some seconds later the new one takes its place, and most of the time it is the same.

The app itself starts the same way: from the copy that is already on your device. A new version comes in the background.

## Why it was slow

An app that was closed forgets everything it had in memory. A phone closes apps all the time. So each start read all games and did all sums again, although nothing had changed.

Measured with 4,887 games, second start, at half the speed of our test computer. That is closer to a phone:

|                                    | Before | Now   |
| ---------------------------------- | ------ | ----- |
| Deja vu                            | 8.1 s  | 0.8 s |
| "This week" on the home page       | 11.0 s | 1.1 s |
| Openings                           | 3.3 s  | 0.6 s |
| First text, with a slow connection | 1.8 s  | 0.3 s |
| First text, with a silent one      | 5.0 s  | 0.3 s |

## How it works, step by step

The big sums:

1. A page asks the worker for `dejaVu`. The worker reads the games, works it out and sends the answer.
2. After that, `keepAnswer` writes the answer into the table `answers`, with the time and the version of the app.
3. You close the app and open it again. The page asks two at the same time: `lastAnswer` (the table) and the worker.
4. The table answers after some milliseconds. The page shows that.
5. The worker answers some seconds later. Its answer replaces the old one, on the page and in the table.

The app:

1. You open the app. The service worker looks for the newest set of files that is complete, and answers with its page.
2. The browser asks the site for `/sw.js`. If it has changed, there is a new version. All its files are fetched while you play.
3. The new service worker takes over. The page notices (`controllerchange`), sees that its own files are from an older version, and shows "Update ready".
4. You press it when it suits you. A reload asks the site first.

## Files to read, in this order

1. `apps/web/src/data/answers.ts`: what is kept, and when it is not used
2. `apps/web/src/data/heavy.worker.ts`: `work`
3. `apps/web/src/data/report.ts`: `useReport`, the first `useEffect`
4. `apps/web/src/openings/overview.ts`: one answer for all filters
5. `apps/web/src/sw.ts`: the `fetch` listener and `kept`
6. `apps/web/src/install/new-version.ts`
7. `apps/web/test/answers.test.ts`, `apps/web/test/sw.test.ts`, then the test with D-620 in `e2e/dejavu.spec.ts`

## Behind the scenes

- **The idea has a name.** It is called "stale while revalidate": show the old one while you check for a new one. It is right when an old answer is much better than none and does no harm for a few seconds.
- **Why not skip the new sum when nothing changed?** You would need a sure way to know that nothing changed. If you miss one case, the page is wrong until something else changes. This way a mistake is gone after some seconds.
- **When is an old answer not used?** When another version of the app made it, because its form may differ. When it is "This week" from yesterday. When you asked something else, for example with a filter. When it belongs to your other Chess.com account.
- **The open entry stays.** You read the first Deja vu entry, and then the new list arrives. If another one were first now, the page would jump. So the page keeps the entry you are looking at (`DejaVuPage.tsx`).
- **Why did Openings need a job of its own?** The page got all games from the worker, 17 MB. Copying that and counting it stopped the page for a second on a phone. Now the worker does the counting, and the answer is small enough to keep.
- **Isn't "saved page first" dangerous?** Note 61 warned about it. A page can be old for one visit. We accept that now, because the header offers the new version as soon as it is here. What must never happen is a page from one version with files from another. That can't, because both come from the same set.

## Common mistakes

- **Showing an old answer without replacing it.** Then nobody can trust the page.
- **Keeping an answer for every filter.** There are thousands of combinations. Only the question a page starts with is kept.
- **Keeping something that is slow to read.** The list of all opening games is 17 MB. Reading it is as slow as the sum.
- **Measuring the first start only.** The first start was never the problem here. Close the browser, open it again and measure the second one.

## Try this

1. Open Deja vu, then look at Application, IndexedDB, movetrace, answers in the developer tools. Delete the row that starts with `dejaVu` and reload.
2. Take `dejaVu` out of `KEPT` in `answers.ts`. Which test in `e2e/dejavu.spec.ts` fails?
3. In `sw.ts`, set `start` to `false`. Which tests in `sw.test.ts` fail, and what does a player on a train notice?
4. Why does `lastAnswer` compare the day only for `week`? Look for another answer that would need it.
