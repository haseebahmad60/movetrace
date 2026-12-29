# 58. Restoring in pages, and two devices without a clock

Decisions D-260 to D-264. Read notes 11 and 20 first.

## What it does

- Log in on a new computer and your progress comes back a page at a time. Settings shows how far it is. If the connection breaks, it goes on from there.
- Practice on the laptop and on the phone. Both end up with the same schedule, even if one has the wrong time.
- The login limit counts for the whole site, not per copy of the server.

## Revisions, step by step

1. An upload starts a transaction. `nextRevision` locks your user row and takes the next number from the sequence `sync_revision`. Say 812.
2. Every mistake, review and attempt this upload writes gets `revision = 812`.
3. A browser asks `GET /api/sync/changes?cursor=...`. The cursor says "I have seen up to revision 805, id x" for each of the three tables.
4. The server answers with the next rows, a new cursor, and `more: true` if a page was full.
5. The browser writes the rows and the cursor in one Dexie transaction. Both are saved or neither is.

So a restore and an ordinary "what's new?" are the same request. A new browser just has no cursor yet.

## Two devices, step by step

Laptop and phone both have puzzle P with a streak of 2, revision 805. Both are offline.

1. The laptop misses P: streak 0. The phone solves it: streak 3.
2. The phone syncs first: "streak 3, built on 805". The server has 805, so it takes it. Now it is revision 812.
3. The laptop syncs: "streak 0, built on 805". The server has 812. So the laptop did not know about the phone's change.
4. `mergeReviews` keeps the more careful one, streak 0, as revision 813.
5. The phone asks for changes after 812 and gets streak 0.

If the laptop syncs first, the result is the same. The tests try both orders, with clocks set to 2020 and 2035.

A game analyzed on two devices follows another rule: the newer analysis wins (note 59).

## Files to read, in this order

1. `packages/core/src/scheduler.ts`: `mergeReviews`
2. `apps/api/src/routes/sync.ts`: `nextRevision`, `settleReview`, then the route `/api/sync/changes`
3. `apps/web/src/account/sync.ts`: `pullChanges`, `applyChanges`, `applySettled`
4. `apps/api/src/rate-limit.ts`: `countHit`
5. `apps/api/test/sync-changes.test.ts` and `e2e/sync.spec.ts`

## Behind the scenes

- **Why lock the user row?** Numbers are handed out in order, but transactions can finish in another order. Without the lock a browser could see 813, remember it, and never ask for an 812 that finishes later.
- **Why remember who wrote a review?** An answer can get lost, for example when you close the tab. The browser then sends again with the old revision. The server sees that the stored version is that browser's own, so it is no conflict.
- **What was slow?** Splitting into pages was not enough. The first version still wasn't done after 90 seconds with 84,000 rows. The badge and the level in the header read all tables again after every page. They pause during a restore now (`useRestoring`). Then the duplicate check for attempts was the slowest part; it reads the keys once now. That gave 12 seconds.

## Common mistakes

- Saving the cursor before the rows. If the tab closes in between, those rows never come.
- Sorting only by revision. Many rows share one, so a page could end in the middle and skip the rest. The id breaks the tie.
- Trusting `Date.now()` from two machines.
- Counting a limit in memory on a host that runs several copies.

## Try this

1. Set `PULL_PAGE` to 10 and log in on a fresh browser profile. Watch the requests, close the tab halfway, and open it again.
2. Remove `, id` from the cursor comparison (`after` in the sync route). Which test fails, and why?
3. In `settleReview`, return `'sent'` always. Which story from above breaks?
