# 118. Sync in pictures

Notes 11, 20, 58 and 59 explain sync part by part. This note shows the whole of it, so you can draw it on a whiteboard.

Four ideas carry everything:

1. **The browser saves first.** The server gets a copy later.
2. **A queue row leaves only when the server says "I have it".** Sending something twice is harmless.
3. **The server numbers every upload.** A browser asks "what came after number 805?".
4. **No device clock decides which review wins.**

## One sync

`syncNow()` runs these steps in this order. It starts 8 seconds after a change, when the app opens, when the internet comes back, when you leave the tab, and when you come back after 5 minutes.

```mermaid
%%{init: {'theme': 'neutral'}}%%
sequenceDiagram
  autonumber
  participant P as Page
  participant DB as IndexedDB
  participant S as sync.ts
  participant A as API
  participant PG as Postgres

  P->>DB: save the attempt and a queue row (one transaction)
  Note over S: 8 seconds later, one tab at a time (Web Lock)

  S->>DB: read the queued games
  S->>A: POST /sync/games (100 at a time, with their mistakes)
  A->>PG: lock the user, take the next revision, save all or nothing
  A-->>S: saved, and "newer" games the server knows better
  S->>DB: take over the newer mistakes, delete the queue rows

  S->>DB: read the queued reviews and attempts
  S->>A: POST /sync/progress (500 at a time, reviews with baseRevision)
  A->>PG: settle each review, save each attempt once
  A-->>S: savedIds, skippedIds, rejectedIds, new revisions
  S->>DB: delete saved and rejected rows, keep skipped ones
  opt some were skipped, because their game is not on the server
    S->>DB: queue those games
    S->>A: send games and progress once more
  end

  opt the daily goal changed
    S->>A: PUT /settings
  end

  loop until more is false
    S->>A: GET /sync/changes?cursor=...
    A->>PG: rows after the cursor, up to 1000 of each kind
    A-->>S: rows, new cursor, more
    S->>DB: write the rows and the cursor (one transaction)
  end

  opt a drill, a game won back, a Lichess puzzle or a rating is new here (note 128)
    S->>A: POST /sync/results
    A->>PG: lock the user, merge with what is stored
  end
```

Sending comes before reading. Work that exists only in this browser is what could get lost.

If a request fails, nothing is undone. The rows are still in the queue and the cursor still points to the last full page. The next try comes after 30 seconds, then after twice as long each time, up to 10 minutes.

## Two devices, one puzzle

Both devices know puzzle P at revision 805, with a streak of 2. Both are offline when you practice.

```mermaid
%%{init: {'theme': 'neutral'}}%%
sequenceDiagram
  participant L as Laptop
  participant A as API
  participant F as Phone

  Note over L: misses P, streak 0
  Note over F: solves P, streak 3
  F->>A: streak 3, built on 805
  Note over A: stored is 805, so the phone knew the latest. Take it.
  A-->>F: revision 812
  L->>A: streak 0, built on 805
  Note over A: stored is 812, so the laptop missed something. mergeReviews keeps the careful one.
  A-->>L: revision 813, streak 0
  F->>A: what came after 812?
  A-->>F: P, revision 813, streak 0
```

Turn the order around and the result is the same. That is the answer to "which change wins?": the more careful one, whoever comes first.

## What each kind of data does when two devices disagree

| Data               | Rule                                                      | Where it is decided                        |
| ------------------ | --------------------------------------------------------- | ------------------------------------------ |
| Attempts           | A log. Both are kept, the same one only once              | Unique index on user, puzzle and time      |
| Reviews            | By revision. Built apart: the more careful state          | `settleReview`, `mergeReviews`             |
| Mistakes           | The newer analysis of the game wins as a whole            | `analyzedAt` in `/sync/games`, `takeNewer` |
| Daily goal         | The last one sent wins                                    | `PUT /settings`                            |
| Engine results     | They go with the analysis they belong to (note 122)       | `game_analyses`, `takeAnalyses`            |
| Drills and more    | Merged field by field, the same in any order (note 128)   | `mergeResults`                             |
| Moves of the games | Not synced. Import again, or move a backup file (note 23) | Chess.com has them                         |

Two of these compare the clocks of two devices: "newer analysis" (D-273 says why that is acceptable) and "newer round" of a drill. A clock that runs ahead can't do much there, because the server turns a time in the future into now.

## Could it be simpler?

An outside review suggested this: the server keeps only the log of attempts, and each device works out its reviews from it. It is a good answer to "what would you do differently?".

- **It would save** `settleReview`, `mergeReviews` and the revision each review is built on. Two devices with the same log get the same schedule.
- **It would not save** the queue, the pages, the cursor, or the part about mistakes. Those are most of the code.
- **It would cost** a rule for the order of attempts, and attempts only have the clock of their device. A change to the schedule rules would also move the dates of old puzzles.

So we kept what works.

## Files to read, in this order

1. `apps/web/src/account/sync.ts`: `runSync`, then `sendGames`, `sendProgress` and `readChanges`
2. `apps/api/src/routes/sync.ts`: `nextRevision`, `settleReview`, then the routes in the order of the picture
3. `packages/core/src/scheduler.ts`: `mergeReviews`, and `packages/core/src/results.ts`: `mergeResults`
4. `apps/api/test/sync-changes.test.ts` and `e2e/sync.spec.ts`

## Common mistakes

- Drawing one arrow "sync" between browser and server. Uploading and reading are separate, and each can break off alone.
- Saying "last write wins". It is true for the daily goal only.
- Forgetting the lock on the user's row. Without it, 813 can be visible before 812, and a browser that has seen 813 never asks for 812.

## Try this

1. Draw the first picture from memory. Then compare.
2. Close the tab in your mind after each arrow. What is in the queue, and what happens at the next start?
3. Both devices solve P, each from streak 2. What streak does P get, and how many attempts are saved? (`mergeReviews` and the table above have the answer.)
